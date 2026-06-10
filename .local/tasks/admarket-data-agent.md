# Admarket.no Data-agent — Automatisk henting av VG-annonsedata

## What & Why
VG Native-annonser administreres via admarket.no (Schibsted). Det finnes ingen offentlig API for å hente ytelsesdata (visninger, klikk, CTR, spend). I dag må man logge inn manuelt, lese av tallene, og føre dem inn i systemet for hånd.

En automatisert agent som logger inn på admarket.no, navigerer til riktig kampanje, og henter ut nøkkeltallene — vil spare tid og gi mye bedre datagrunnlag for AI-analyse og kampanjeoptimalisering.

## Done looks like
- Admin-panelet har en «VG Native»-seksjon under Annonsestudio/Kampanjer med en «Hent data»-knapp
- Når knappen trykkes, logger agenten inn på admarket.no med lagrede credentials, navigerer til kampanjeoversikten, og henter: kampanjenavn, visninger/impressions, klikk, CTR, spend, og datoperiode
- Dataene lagres i ad_performance_snapshots og kobles til riktig intern kampanje via kampanjenavn eller UTM-matching
- Kampanjeoversikten viser VG-data side om side med Facebook/Google-data
- Manuell trigger (knapp) + valgfri automatisk synk (planlagt jobb, f.eks. 1x daglig)
- Feilhåndtering: tydelig melding hvis innlogging feiler eller siden har endret struktur

## Out of scope
- Oppretting av nye kampanjer på admarket.no (kun lesing)
- Endring av eksisterende VG-annonser via agenten
- Integrasjon med andre Schibsted-plattformer (Finn.no osv.)
- Lagring av admarket-passord i klartekst (bruk miljøvariabler/secrets)

## Tasks
1. **Puppeteer-oppsett og innlogging** — Installer Puppeteer (headless Chrome) og bygg en modul som logger inn på admarket.no med credentials fra miljøvariabler. Håndter 2FA hvis nødvendig, og verifiser at innlogging lyktes.

2. **Data-scraping modul** — Naviger til kampanjeoversikten etter innlogging, parse tabellen med kampanjer og hent ut: kampanjenavn, impressions, klikk, CTR, spend, og periode. Returner som strukturert JSON.

3. **API-endepunkt og lagring** — Nytt admin-endepunkt `POST /api/admin/ads/sync-admarket` som trigger agenten, lagrer resultatet i ad_performance_snapshots (med `platform: 'vg'`), og kobler data til eksisterende kampanjer via navnematching.

4. **Admin UI-integrasjon** — Legg til «Hent VG-data»-knapp i kampanjeoversikten. Vis siste sync-tidspunkt og VG-spesifikke KPIer (impressions, klikk, CTR, spend) i kampanjedetaljvisningen.

5. **Planlagt synk (valgfri)** — Legg til en daglig jobb i scheduler som automatisk henter admarket-data kl 08:00, med feilhåndtering og varsling ved gjentatte feil.

## Relevant files
- `server/routes/ads.ts`
- `server/scheduler/marketing-jobs.ts`
- `server/scheduler/index.ts`
- `shared/schema.ts:1890-1950`
- `client/src/components/admin/KampanjerDashboard.tsx`
- `client/src/components/admin/CampaignAnalysisTab.tsx`
