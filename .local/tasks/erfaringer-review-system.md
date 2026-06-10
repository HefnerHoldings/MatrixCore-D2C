# Erfaringer — Kundetilbakemelding og automatisk e-post

## What & Why

Bygge et komplett kundeanmeldelse-system med offentlig side (`/erfaringer`), flersteg-skjema med flerdimensjonal scoring, og automatisk e-post som sendes til kunder ~2,5 uker etter ordrestatus endrer seg til "processing". SEO-optimalisert URL `/erfaringer` gir organisk synlighet for søkeord som "betakaroten erfaringer", "Ditt Produkt erfaringer", etc.

### Scoring-dimensjoner (revidert)

De eksisterende dimensjonene (solbrunGlød, hudkvalitet, hår, negler, generellEffekt) erstattes med 5 dimensjoner som er psykologisk uavhengige — slik at én dårlig opplevelse ikke ødelegger hele vurderingen:

1. **Gyllen glød** (`gyllenGlod`) — Hovedeffekten: solbrun farge uten sol. Dette er primærgrunnen folk kjøper.
2. **Hudkvalitet** (`hudkvalitet`) — Mykhet, jevnhet, utstråling. Beholdes fra eksisterende.
3. **Opplevd verdi** (`opplevdVerdi`) — Føles produktet verdt prisen? Fanger prisoppfatning uten å tvinge "billig/dyrt".
4. **Brukervennlighet** (`brukervennlighet`) — Tablettstørrelse, svelging, daglig rutine. Lett å score positivt selv om effekt tar tid.
5. **Ville anbefalt** (`villeAnbefalt`) — NPS-lignende: "Ville du anbefalt Ditt Produkt til en venn?" Fanger totalinntrykk.

Begrunnelse: Hår og negler fjernes fordi betakaroten har minimal dokumentert effekt der — dette gir unødvendig lave scorer. "Generell effekt" erstattes med "Ville anbefalt" som er mer intuitiv og mer verdifull for markedsføring. "Opplevd verdi" og "Brukervennlighet" er dimensjoner der de fleste scorer positivt, som balanserer mot eventuell skuffelse på glød.

## Done looks like

- `/erfaringer` er en offentlig side som viser godkjente kundeanmeldelser med flerdimensjonal scoring, gjennomsnitt, og attributt-barometere
- Et flerstegs innsendingsskjema er tilgjengelig på `/erfaringer` (og via direkte lenke med token):
  - Steg 1: Verifisering (e-post + ordrenummer, eller automatisk via token fra e-post)
  - Steg 2: 5-dimensjonal scoring (1-5 stjerner per dimensjon) med visuell slider/stjerne-input
  - Steg 3: Totalvurdering (1-5), tittel, fritekst, og valgfri bildeopplasting
  - Steg 4: Takk-side med info om belønningskode (100 kr) som sendes etter godkjenning
- Automatisk e-post sendes via Resend ~17 dager etter ordrestatus ble "processing" — med personlig lenke som forhåndsutfyller kundeinfo
- Scheduler-jobb kjører daglig og finner ordrer som kvalifiserer for review-forespørsel
- `reviewRequestSentAt`-felt på `orders`-tabellen sporer hvem som har fått e-post (unngår duplikater)
- Admin-panelet (ReviewsTab) viser de nye dimensjonene og fungerer som før med moderering
- Sitemap oppdateres med `/erfaringer`
- Ruten bruker eksisterende dark hero-mønster

## Out of scope

- Videoanmeldelser (eksisterer allerede, endres ikke)
- Endring av belønningslogikk (100 kr tekst / 500 kr video forblir)
- NPS-rapport eller analyse-dashboard basert på scoring-data
- A/B-testing av e-postinnhold
- Integrasjon med WooCommerce reviews (vi bruker eget system)

## Tasks

1. **Schema-oppdatering** — Oppdater `productReviews`-tabellen: erstatt `solbrunGlod`, `har`, `negler`, `generellEffekt` med `gyllenGlod`, `opplevdVerdi`, `brukervennlighet`, `villeAnbefalt` (behold `hudkvalitet`). Legg til `reviewToken` (varchar, unik) for token-basert tilgang. Legg til `reviewRequestSentAt` (timestamp) på `orders`-tabellen. Kjør db:push.

2. **Review-forespørsel e-post** — Ny `sendReviewRequestEmail()`-funksjon i `server/email.ts` med Ditt Produkt-branding. Inneholder personlig lenke med token til `/erfaringer?token=xxx`. Ny scheduler-jobb i `server/scheduler/ecommerce-jobs.ts` som daglig finner ordrer der `wooStatus = 'processing'` og `createdAt` er ~17 dager siden og `reviewRequestSentAt` er null, genererer token, lagrer på ordren, og sender e-posten.

3. **Backend-endepunkter** — Oppdater `server/routes/reviews-pipeline.ts`: nytt `GET /api/reviews/verify-token/:token` som returnerer kundeinfo og ordredetaljer for forhåndsutfylling. Oppdater `POST /api/reviews` til å akseptere de nye dimensjonene. Oppdater `GET /api/reviews/stats` til å returnere gjennomsnitt for de nye dimensjonene.

4. **Offentlig /erfaringer-side** — Ny React-side i `client/src/pages/erfaringer.tsx` med dark hero-seksjon, godkjente anmeldelser med de 5 attributt-barometerne, og flerstegs innsendingsskjema. Registrer i `App.tsx` og legg til i `darkHeroPages`. Oppdater sitemap.

5. **Admin-oppdatering** — Oppdater `ReviewsTab.tsx` til å vise de nye dimensjonene i stedet for de gamle. Oppdater barometere og modererings-visning.

## Relevant files

- `shared/schema.ts:1025-1125`
- `server/routes/reviews-pipeline.ts`
- `server/email.ts:133-182`
- `server/scheduler/ecommerce-jobs.ts`
- `server/scheduler/index.ts`
- `client/src/components/ReviewSection.tsx`
- `client/src/components/admin/ReviewsTab.tsx`
- `client/src/App.tsx`
- `server/sitemap.ts`
- `client/src/pages/home.tsx`
