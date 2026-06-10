# Analyse: AI-spørreundersøkelse om kunde-tilfredshet med trinnvis belønning

Dato: mai 2026 (oppdatert v2 etter bruker-tilbakemelding; v3-merker lagt til mai 2026 etter implementasjon)
Status: ✓ **Implementert** — alle 8 foreslåtte tasker (A–H) levert via prosjekt-tasker #841–#846 + #850–#852. Se kapittel 11 for hva som ble bygget vs. opprinnelig forslag, og `replit.md` for tekniske detaljer.
Forfatter: agent-analyse for ikke-teknisk eier

---

## 0. Hva som er nytt i v2

Etter første runde tilbakemelding fra eier ble omfanget utvidet:

1. **Vi bygger ikke bare ÉN undersøkelse — vi bygger en gjenbrukbar bygger.** En visuell flyt-bygger på canvas hvor man kan lage hvilken som helst undersøkelse, sette regler for målgruppe, timing, produkt-kobling og premier. AI hjelper med å foreslå spørsmål og flyt.
2. **Etisk avklaring**: 100 kr tilbys åpent og uforbeholdent. Trinn 2 (300 kr bilde / 500 kr video) og trinn 3 (5 000 kr) avsløres kun ETTER at kunden har svart positivt og på en måte vi kan bruke i markedsføring. Dette er essensielt et review-system med trinnvis avsløring — ikke betinget på "skjul-pris-fram-til-kunden-er-låst-inn"-mønster. Dette er etisk forsvarlig.
3. **Konkret produkt-research er gjennomført** for vitapura.com, jerngryter.no og virena.no — se kapittel 2.
4. **Tilbake-komme-flyt**: kunden låses ikke til å fullføre alt på én gang. Tilbud om bilde/video/intervju kan stå åpent i N dager, og kunden kan laste opp senere fra e-post-lenke eller fra "Min side" på alle tre nettsteder.
5. **Admin-godkjenning på alt over 100 kr**: dedikert godkjennings-kø i admin med egen seksjon per medium-type (bilde, video) og per trinn (UGC, intervju-kandidat). Auto-utstedelse er kun for de 100 kr.

---

## 1. Sammendrag (TL;DR) — ✓ Implementert

Tre belønnings-trinn:

| Trinn | Belønning | Når avsløres det? | Utstedelse |
|---|---|---|---|
| 1. Deltagelse | 100 kr gavekort | Tilbys åpent i invitasjonen | **Auto** når undersøkelsen er fullført |
| 2a. UGC bilde | 300 kr gavekort | Avsløres kun hvis kunden svarer positivt | **Admin-godkjenning kreves** |
| 2b. UGC video | 500 kr gavekort | Avsløres samtidig med 2a — kunden velger bilde eller video | **Admin-godkjenning kreves** |
| 3. Intervju | 5 000 kr gavekort *eller* årsforbruk | Avsløres kun hvis kunden svarer svært positivt | **Admin-godkjenning + intervju gjennomført** |

Kunden kan komme tilbake senere (fra e-post-lenke eller "Min side") for å laste opp bilde/video — alt åpent i 30 dager etter at tilbudet ble vist.

Gavekort skal kunne brukes på `virena.no`, `vitapura.com`, `jerngryter.no`.

To leveranser samtidig:

- **Leveranse A (motoren)**: Visuell node-graf-bygger på canvas, gjenbrukbar for vilken som helst undersøkelse. Bruker `@xyflow/react` som vi allerede har i `WorkflowBygger.tsx`. AI-assistent foreslår spørsmål og flyt-grener.
- **Leveranse B (første konkrete bruk)**: Den trinnvis-belønnede tilfredshets-undersøkelsen for Ditt Selskaps flaggskip-produkter, satt opp gjennom byggeren.

Kjerneanbefalingen:

- **Bygg byggeren først**, ikke parallelt med innholdet. Hardkode én undersøkelse rett inn i koden vil bli kastet bort så snart eier vil ha en ny en.
- **AI-prompts gjøres editérbare i admin** (ikke gjemt i koden). Eier kjenner produktene best og vil endre språkbruk, "hva regnes som veldig positivt", merkevare-stemme, osv.
- **Hard juridisk gate** mellom hvert trinn (informert samtykke + signatur + bevis-logging).
- **Gjenbruk eksisterende infrastruktur**: WorkflowBygger som basis for canvas-flyten, `product_reviews` for skala-felt, `consent_log`, Resend, Twilio, OpenAI, og referral-token-mønsteret.
- **Stor blokker fortsatt åpen**: ekte multi-front gavekort-system (`gift_cards`-tabellen) finnes ikke. Må bygges før noe utbetales på tvers av tre nettsteder.

---

## 2. Komplett produkt-portefølje (research mai 2026) — ✓ Implementert

### 2.1 vitapura.com (kosttilskudd, regi: Ditt Selskap AS)

| Produkt | Kategori | Posisjonering | Spørsmåls-tema |
|---|---|---|---|
| **Ditt Produkt** | Hud, hår & negler | "Norges sterkeste betakaroten — helhetlig skjønnhetsprodukt" | Brunfarge, hudkvalitet, hår/negler, varighet, soleksem |
| **Alpha Man** | Menns helse & prestasjon | "Multivitamin med 6 urteekstrakter for stamina, testosteron, vitalitet" | Energi, stamina, fokus, testosteron-følelse, søvn, prestasjon |
| **Royal Burner** | Vektkontroll | "Reduserer sultfølelse og søtsug, støtter forbrenning" | Sult, søtsug, vekt-utvikling, energi, bivirkninger |
| **Vita Woman** | Kvinners helse | "Feel like you, everyday" (ikke fullt undersøkt) | Hormonbalanse, energi, hud, søvn (TBD) |

Ditt Selskap har minst **4 aktive produkter** — ikke bare Ditt Produkt som først antatt. Dette betyr undersøkelsen MÅ være produkt-spesifikk fra dag én.

### 2.2 virena.no (hudpleie, regi: Ditt Selskap AS / Hefner Group)

13 produkter i kategori "Hudpleie". Identifisert direkte:

| Produkt | Pris | Kategori | Spørsmåls-tema |
|---|---|---|---|
| **Hydrate & Revive Face Moisturiser** | 475 kr (abo: 403/mnd) | Ansiktskrem, normal/tørr hud | Hydrering, klima-tåle, lukt, absorpsjon |
| **Matte & Poreless Face Moisturiser** | 475 kr (abo: 403/mnd) | Ansiktskrem, fet hud | Mattering, pore-utseende, varighet i løpet av dagen |
| **Luxe Facial Kit** | 799 kr (-25% fra 1050) | Sett: krem + tilbehør | Helhets-opplevelse, "verdi for pris", presentasjon |

Resten av sortimentet bør hentes fra eier eller via produktkatalog-endepunkt før byggeren tas i bruk for Virena.

### 2.3 jerngryter.no (kjøkken/støpejerns-gryter)

Identifisert: **Røros-serien** (rødt støpejern), inkluderer:
- Stor gryte
- Lav gryte
- Sauskjele
- Stekepanne
- Komplett grytesett (-13%, -500 kr-rabatt aktiv)

**Helt annen produkt-kategori** enn kosttilskudd. Spørsmål må handle om: matkvalitet, varmefordeling, vekt, vedlikehold, holdbarhet, presentasjon, opplevelse av å lage mat. NPS-spørsmålet "anbefaler du til en venninne" må omformuleres til kjøkken-kontekst.

### 2.4 Konsekvens for design

- **Spørsmåls-bibliotek må være per produkt-kategori**, ikke per produkt. Vi grupperer:
  - `kosttilskudd-skjonnhet` (Ditt Produkt, Vita Woman)
  - `kosttilskudd-helse-menn` (Alpha Man)
  - `kosttilskudd-vektkontroll` (Royal Burner)
  - `hudpleie-ansiktskrem` (Hydrate & Revive, Matte & Poreless)
  - `hudpleie-sett` (Luxe Facial Kit)
  - `kjokkenutstyr-stopejern` (alle Røros-varianter)
- AI-assistenten foreslår spørsmål basert på produkt-kategori + valgfri "spør AI om noe spesifikt" prompt fra eier.

---

## 3. Visuell flyt-bygger på canvas (Leveranse A) — ✓ Implementert (Task #842 + #843)

### 3.1 Hvorfor en bygger?

Eier vil ikke at hver ny undersøkelse skal kreve at en utvikler endrer kode. Eksempler på fremtidige undersøkelser eier vil lage selv:

- "Hvorfor sa du opp abonnementet?" (utløser når kunde kansellerer)
- "Hvordan opplevde du leveransen?" (utløser 3 dager etter ordre-status `delivered`)
- "Royal Burner — vekttap-historie" (krever 8 ukers bruk + selvrapportert vektnedgang)
- "Hvilken hudtype passer Hydrate & Revive best for?" (research-undersøkelse for produkt-utvikling)

Hver av disse har: målgruppe-regler, timing, produkt-kobling, spørsmåls-flyt med forgreninger, og premier. En bygger lar eier lage og endre disse uten utvikler-bistand.

### 3.2 Teknisk fundament (eksisterende vi gjenbruker)

`WorkflowBygger.tsx` finnes allerede med `@xyflow/react` (React Flow v12):

- Tre-kolonners layout (node-bibliotek, lerret, inspektør)
- Drag-and-drop node-plassering
- Edge-koblinger med betingede håndtak (true/false-grener)
- Sanntids test-kjøring med per-node output-visning

**Vi kopierer dette mønsteret** og lager en søsken-side `Undersokelse-Bygger.tsx` med survey-spesifikke nodetyper. Dette er sentralt — vi får kjent designspråk, kjente komponenter, og batterier inkludert.

### 3.3 Node-typer (det visuelle vokabularet)

```
[ TRIGGER ]                        [ SPØRSMÅL ]                  [ LOGIKK ]
- ordre-fullført + N dager         - NPS (0-10)                  - Forgrening (regel)
- abonnement-kansellert            - Stjerne-skala (1-5)         - Slutt-node
- manuell utsendelse               - Multi-valg                  - AI-sentiment-evaluering
- segment-medlemskap               - Fritekst (AI-analyseres)    
                                    - Bilde-opplasting          [ HANDLING ]
[ MÅLGRUPPE ]                      - Telefon/e-post             - Send e-post (template-velger)
- Filter: produkt kjøpt            - Samtykke-hake (eksplisitt) - Send SMS
- Filter: dager siden ordre        - Signatur                   - Utsted gavekort (verdi, front)
- Filter: ikke-kansellert                                       - Logg samtykke (consent-type)
- Filter: minst N kjøp                                          - Flagg til admin (kø-navn)
- Ekskluder: tidligere svart                                    - Tilbud-grein åpnes (revealReward)
                                                                
                                                                [ AI ]
                                                                - AI: foreslå spørsmål
                                                                - AI: sentiment-bucket
                                                                - AI: oppsummer fritekst
```

### 3.4 Eksempel på flyt for "Ditt Selskap tilfredshets-undersøkelse"

```
[Trigger: ordre fullført, +30 dager, produkt ∈ {Ditt Produkt, Alpha Man, Royal Burner, Vita Woman}]
   ↓
[Målgruppe-filter: ikke-kansellert, ingen tidligere undersøkelse siste 12 mnd]
   ↓
[Handling: Send e-post (template "tilfredshet_invite", inkl. token-lenke)]
   ↓
[--- Kunden klikker lenken og lander på storefront ---]
   ↓
[Spørsmål 1: NPS — "Hvor sannsynlig at du anbefaler {{produkt}} til en venninne? 0-10"]
   ↓
[Spørsmål 2-4: Produkt-spesifikke stjerner (autogenerert fra produkt-kategori)]
   ↓
[Spørsmål 5: Fritekst — "Hva er det beste — eller mest skuffende — med {{produkt}}?"]
   ↓
[AI: sentiment-bucket → 'veldig_positiv' | 'positiv' | 'nøytral' | 'negativ']
   ↓
[Handling: Utsted 100 kr gavekort + send takk-e-post]
   ↓
[Forgrening: bucket?]
   ├── 'negativ' → [Flagg til kø "kunde-service-oppfølging"] → SLUTT
   ├── 'nøytral' → SLUTT
   ├── 'positiv' → [Vis trinn 2-tilbud] → ...
   └── 'veldig_positiv' → [Vis trinn 2-tilbud] → ...
                                ↓
                                [Spørsmål: velg medium (bilde 300 kr / video 500 kr) + sitat + 3 samtykker]
                                ↓
                                [Forgrening: medium sendt inn?]
                                ├── nei → SLUTT
                                └── ja → [Flagg til kø "ugc-godkjenning" (med medium-type)]
                                          ↓
                                          (manuell godkjenning skjer i admin — ikke node)
                                          ↓
                                          [Handling: utsted 300 kr (bilde) eller 500 kr (video) + e-post]
                                          ↓
                                          [Forgrening: var bucket = 'veldig_positiv'?]
                                          ├── nei → SLUTT
                                          └── ja → [Vis trinn 3-tilbud]
                                                    ↓
                                                    [Spørsmål: telefon + samtykker + valg av belønning]
                                                    ↓
                                                    [Handling: registrer viljeserklæring]
                                                    ↓
                                                    [Flagg til kø "intervju-kandidat"] → SLUTT
                                                    (5 000 kr utstedes ikke automatisk — manuelt etter intervju)
```

### 3.5 AI-assistent i byggeren

Tre AI-superkrefter (alle kjørt via OpenAI-integrasjonen vi har):

1. **"Foreslå spørsmål"** — eier velger produkt/kategori, AI genererer 5–8 forslag med begrunnelse. Eier velger hvilke som skal med.
2. **"Foreslå flyt"** — eier beskriver målet ("jeg vil finne ut hvorfor folk kansellerer Royal Burner-abonnement"), AI lager hele node-grafen som utgangspunkt.
3. **"Forbedre denne flyten"** — eier markerer en eksisterende flyt og spør "har jeg glemt noe viktig?". AI analyserer og foreslår tillegg (f.eks. "du mangler eksklusjonsfilter for kunder som allerede har klagd").

AI-promptene lagres som administrer-bare templates i en ny `ai_prompt_templates`-tabell, slik at eier kan justere språkbruk, tone og eksempler uten å redigere kode.

### 3.6 Datamodell (skisse)

```
surveys                          (id, name, description, status, frontIds[], featureKey)
survey_versions                  (id, surveyId, graphJson, publishedAt, createdBy)
survey_invitations               (id, surveyId, customerEmail, orderId, productId, token, sentAt, expiresAt)
survey_responses                 (id, invitationId, completedAt, npsScore, starScores{}, freeText, aiSentiment, aiBucket, aiThemes[])
survey_open_offers               (id, responseId, tier ['ugc'|'interview'], status ['pending'|'submitted'|'expired'], expiresAt, resumeToken)
survey_reward_grants             (id, responseId, tier, kind, amountOre, status, frontIds[], giftCardId, approvedBy, approvedAt)
survey_ugc_submissions           (id, responseId, mediumType ['image'|'video'], filePath, quote, consents{}, moderationStatus, approvedBy, approvedAt, rejectionReason, criteriaQuality bool, criteriaRepresentable bool, criteriaRelevant bool, aiPrescreenScores{})
survey_interview_intents         (id, responseId, phone, preferredTime, rewardChoice, status, scheduledAt, completedAt, approvedBy, criteriaQuality bool, criteriaRepresentable bool, criteriaRelevant bool)
survey_approval_queue            (id, itemType ['ugc_image'|'ugc_video'|'interview_intent'], itemId, frontId, status, assignedTo, priority, slaDeadline, createdAt)
ai_prompt_templates              (id, key, name, model, systemPrompt, userPromptTemplate, version)
```

### 3.7 Front-end render-motor

Når eier publiserer en flyt, en separat **storefront survey-renderer** leser `graphJson` og navigerer kunden gjennom node-grafen. Bruker eksisterende mønster fra `QuizSteg.tsx`. Skjermene gjenbruker komponenter fra storefront-mal (knapper, stjerner, fritekst, opplastnings-felt).

### 3.8 Tilbake-komme-flyt og to inngangs-punkter

Kunden skal IKKE måtte fullføre alle trinn på én sammenhengende økt. Når en kunde svarer positivt og får trinn 2-tilbudet, opprettes en `survey_open_offers`-rad som holder tilbudet åpent i 30 dager. Kunden kan da komme tilbake fra to ulike inngangs-punkter:

**Inngang A: e-post-lenke**
- Etter undersøkelsen er fullført sendes en bekreftelses-e-post med "Vil du dele bilde/video og få 300/500 kr ekstra? Klikk her" og en signert resume-token-lenke (HMAC, samme mønster som referral-token)
- Lenken åpner direkte på opplastings-skjermen, ingen pålogging nødvendig
- Påminnelses-e-post på dag 7, 14 og 21 hvis tilbudet ikke er brukt
- Ny e-post når bilde/video er godkjent og 300/500 kr utstedt

**Inngang B: "Min side" på alle tre nettsteder**
- Ny seksjon "Mine tilbud" på Min side (virena.no, vitapura.com, jerngryter.no)
- Viser åpne tilbud med tellverk: "Du har 18 dager igjen til å laste opp bilde og motta 300 kr ekstra"
- Knapp som tar kunden direkte til opplastings-skjermen
- Krever pålogging (i motsetning til e-post-lenken som har innebygd token)

**Tilstand-håndtering**
- En kunde kan ha flere åpne tilbud samtidig (én per produkt + per undersøkelse)
- Statuser: `pending` (vist, ikke handlet), `submitted` (lastet opp, venter godkjenning), `approved` (godkjent og belønning utstedt), `rejected` (avvist av admin), `expired` (30 dager passert uten innsending)
- Kunden ser tydelig status på Min side: "Venter på godkjenning" / "Godkjent — 300 kr utstedt" / "Avvist (årsak)"

### 3.9 Admin-godkjennings-kø

Alt over 100 kr går gjennom en dedikert kø. Ny admin-side `Godkjennings-ko.tsx` med tre faner:

**Fane 1: Bilder til godkjenning (300 kr)**
- Tabell: kunde, produkt, dato, tommelnegl, antall dager siden innsending
- Klikk-til-detalj: full-størrelse bilde, sitat-tekst, samtykke-haker, AI-flagg ("ser AI-generert ut: 12% sannsynlighet")
- Knapper: [Godkjenn og utbetal 300 kr] | [Avvis med årsak]

**Fane 2: Videoer til godkjenning (500 kr)**
- Samme oppsett som bilder, men med video-spiller
- Auto-genererert AI-transkripsjon i sidepanelet (lar admin lese gjennom uten å se hele videoen)
- AI-flagg for innhold (negative ord, helsekrav, navn på konkurrent-produkter)

**Fane 3: Intervju-kandidater (5 000 kr / årsforbruk)**
- Tabell med viljeserklæringer
- Statuser: `pending_review` → `selected_for_outreach` → `interview_scheduled` → `interview_completed` → `rights_transferred` → `rewarded`
- Kontakt-knapper (åpne e-post / ringe via Twilio click-to-call)
- Notat-felt per kandidat (delt mellom admin-brukere)

**Felles på alle faner**
- Filter: front, produkt, datointervall, AI-bucket, status
- SLA-varsel: rød pil hvis innsending er > 7 dager gammel uten godkjenning
- Eksport til CSV
- Aktivitets-logg per element (hvem godkjente når, hva ble skrevet)
- Drift-varsel utløses ved 5+ ubehandlede elementer eldre enn 3 dager (gjenbruker `dispatchAdHocAlert`)

**Godkjennings-kriterier (vises som sjekkliste i admin-detaljvisningen)**

Godkjenning er IKKE basert på sentiment alene — sentiment styrer hvilket tilbud kunden ser, mens admin vurderer det innsendte materialet etter tre objektive kriterier:

1. **Kvalitet** — er bilde/video/uttalelse god nok til å brukes i markedsføring?
   - Bilde: skarpt, godt lys, produkt synlig, ingen forstyrrende bakgrunn
   - Video: hørbart lyd, stabilt bilde, varighet 10-90 sek, kunde og produkt tydelig
   - Sitat: forståelig norsk, fri for skrivefeil som ødelegger budskapet

2. **Representerbart** — kan vi faktisk vise dette offentlig?
   - Ingen mindreårige eller andre identifiserbare personer som ikke har samtykket
   - Ingen åsteder/lokaler som krever separat tillatelse
   - Ingen logoer fra konkurrent-merker eller andre selskaper i bakgrunnen
   - Kunden ser ut til å være den som faktisk bruker produktet (ikke et lagerbilde)
   - Ingen påstander vi ikke kan dokumentere (særlig medisinske påstander om kosttilskudd)

3. **Relevant** — passer det til produktet og merkevaren?
   - Faktisk handler om produktet kunden kjøpte (ikke et søsken-produkt eller noe annet)
   - Tone og stil passer merkevaren (Ditt Selskap premium-skjønnhet, Virena profesjonell hudpleie, Jerngryter nordisk-håndverk)
   - Innholdet er noe vi reelt vil bruke — ikke bare "teknisk OK men ubrukelig"

Hver innsending gis tre haker i admin-UI:
```
[ ] Kvalitet OK
[ ] Representerbart OK
[ ] Relevant OK
[ Godkjenn og utbetal ]   [ Avvis med årsak ]
```
Alle tre må krysses før "Godkjenn"-knappen blir aktiv. Ved avvisning velger admin én av faste avvisnings-årsaker (kvalitet/representerbart/relevant/annet) + valgfri kommentar som sendes til kunden.

AI hjelper med pre-screening og setter foreslåtte verdier på hakene basert på automatisk analyse (kvalitets-score, ansiktsgjenkjenning for samtykke-sjekk, transkripsjon-analyse), men admin har siste ord.

---

## 4. Spørsmåls-design og rangering (oppdatert per produkt-kategori) — ✓ Implementert (Task #845)

### 4.1 Spørsmåls-bibliotek per kategori

Eksempler — alle valgbare i byggeren, AI foreslår de mest relevante per produkt:

#### Kosttilskudd-skjønnhet (Ditt Produkt)
- NPS, så:
- Stjerner: brunfarge, hudkvalitet, hår/negler, varighet
- Fritekst: "Hva har du opplevd etter 4-8 uker?"

#### Kosttilskudd-helse-menn (Alpha Man)
- NPS, så:
- Stjerner: energi, stamina, fokus, søvnkvalitet
- Fritekst: "Hvor merker du forskjellen mest i hverdagen?"

#### Kosttilskudd-vektkontroll (Royal Burner)
- NPS, så:
- Stjerner: sult-reduksjon, søtsug-reduksjon, vekt-utvikling, bivirkninger (omvendt skala)
- Fritekst: "Hvordan har vekten din utviklet seg, og hva har vært enklest/vanskeligst?"
- Helse-disclaimer i UI: ingen påstander om medisinsk effekt

#### Hudpleie-ansiktskrem (Virena)
- NPS, så:
- Stjerner: hydrering, lukt, absorpsjon, tåler hverdag/klima
- Fritekst: "Hvordan har huden din endret seg?"

#### Kjøkkenutstyr-støpejern (Jerngryter)
- NPS reformulert: "Hvor sannsynlig at du anbefaler {{produkt}} til en venn som er glad i matlaging? 0-10"
- Stjerner: varmefordeling, vekt/håndtering, vedlikehold, mat-resultat
- Fritekst: "Beskriv en rett du har laget — og hvordan grytene endret resultatet"

### 4.2 Sentiment-rangering (oppdatert)

```
nps_score:        0-10
star_average:     gjennomsnitt av kategori-spesifikke stjerne-spørsmål, 0-5
ai_sentiment:     -1.0 til +1.0 (OpenAI-prompt på fritekst)
ai_themes:        ['effekt', 'pris', 'service', ...] (for filtrering i admin)
ai_red_flags:     bool (bivirkning, helsekrav, krever oppfølging)

bucket =
  IF ai_red_flags = true
    → 'krever_oppfølging' (uavhengig av annet — alltid prioritet)
  ELSE IF nps_score >= 9 AND star_average >= 4.5 AND ai_sentiment >= 0.8
    → 'veldig_positiv'
  ELSE IF nps_score >= 8 AND star_average >= 4.0 AND ai_sentiment >= 0.5
    → 'positiv'
  ELSE IF nps_score >= 7 AND star_average >= 3.5
    → 'nøytral'
  ELSE
    → 'negativ' (flagg til support)

Tersklene konfigureres i byggeren — eier kan justere "hvor høyt skal latteren være"
for hver enkelt undersøkelse.
```

---

## 5. Belønnings-mekanikk (oppdatert med etisk avklaring) — ✓ Implementert (Task #841 + #844)

### 5.1 Avsløring vs. utbetaling

Eier presiserte: **trinn 2 og 3 avsløres kun ETTER at kunden har svart positivt**. Dette er etisk forsvarlig fordi:

1. Trinn 1 (100 kr) er åpent annonsert i invitasjonen — ingen overraskelse, ingen psykologisk press.
2. Trinn 2/3 er belønning for noe kunden GJØR (sender bilde, sier ja til intervju), ikke for hva kunden SVARER. Pengene er kompensasjon for tid og lisens-rettigheter.
3. Vi forutsetter ikke at kunden løy om å være positiv for å få mer penger — fordi de visste ikke om mer penger fantes mens de svarte.

Dette er det samme mønsteret som dagens video-anmeldelse-system: tekst gir 100 kr, video gir 500 kr, men man velger video først ETTER man har bestemt seg for å skrive en positiv tekst.

### 5.2 Anti-juks fortsatt nødvendig

Selv med åpen avsløring må vi unngå at:
- Samme kunde svarer fra to e-poster og laster opp samme bilde
- Noen "test-bestiller" et produkt for så å påberope seg å være "veldig positiv"
- AI-genererte bilder sendes inn som ekte kunde-bilder

Tiltak:
- Verifisert kjøp obligatorisk (ordre > 30 dager)
- HMAC-signert engangs-token i invitasjons-lenken
- Manuell admin-godkjenning av bilder (samme som video_reviews)
- Rate-limit per IP/enhet
- AI-bilde-deteksjon på opplastede bilder (OpenAI vision kan flagge "ser AI-generert ut")
- Manuell oppringning før 5 000 kr utbetales

### 5.3 Belønnings-trinn — mekanikk

Identisk med v1 av analysen, kort gjengitt:

| Trinn | Når utstedes | Juridisk natur | Godkjenning |
|---|---|---|---|
| 100 kr | Umiddelbart etter siste skjerm fullført | Gave/takk | Auto (eneste auto-trinn) |
| 300 kr (bilde) | Etter admin-godkjenning av bilde + samtykker | Vederlag for ikke-eksklusiv lisens (3 år) | Admin-godkjenning i kø-fane "Bilder" |
| 500 kr (video) | Etter admin-godkjenning av video + samtykker | Vederlag for ikke-eksklusiv lisens (3 år) — høyere fordi video krever mer arbeid og har høyere markedsføringsverdi | Admin-godkjenning i kø-fane "Videoer" |
| 5 000 kr / årsforbruk | Etter intervju gjennomført + signert rettighets-overdragelse | Vederlag for evig royalty-fri lisens + viljeserklærings-honorar | Admin-godkjenning i kø-fane "Intervju-kandidater" — hver behandles som case |

**Felles for alle godkjente trinn**: kunden får e-post med utfallet ("Godkjent — 300 kr utstedt" / "Avvist — årsak: [tekst]") og tilsvarende oppdatering på Min side.

---

## 6. Eksisterende infrastruktur — gjenbruks-tabell (oppdatert) — ✓ Implementert

| Behov | Eksisterende komponent | Hva må bygges |
|---|---|---|
| Visuell flyt-bygger | `WorkflowBygger.tsx` + `@xyflow/react` | Søsken-side `Undersokelse-Bygger.tsx` med survey-spesifikke nodetyper |
| AI-assistent | `javascript_openai`-integrasjon | `ai_prompt_templates`-tabell + admin-redigerings-UI + 3 AI-handlinger ("foreslå spørsmål", "foreslå flyt", "forbedre flyt") |
| Storefront-renderer | `QuizSteg.tsx` som mønster | Ny `SurveyRunner.tsx` som tolker `graphJson` og navigerer node-grafen |
| Engangs-token | `referral-token.ts` (HMAC) | To token-typer: `survey_invite` (start) og `survey_resume` (komme tilbake til opplastings-skjerm) |
| E-post / SMS | Resend + Twilio | Templates: invitasjon, takk-100, ugc-tilbud-resume, ugc-påminnelse-7d/14d/21d, ugc-godkjent-300/500, ugc-avvist, intervju-tilbud, intervju-takk-uten-uttak |
| Bilde- og video-opplasting | object_storage + video_reviews-pattern | Ny `survey_ugc_submissions`-tabell med `mediumType` + opplastings-flyt på storefront og fra Min side |
| **Min side med "Mine tilbud"** | Sjekk: finnes Min side på alle 3 fronter i dag? Mest sannsynlig delvis. | Ny seksjon på Min side, koblet til `survey_open_offers` |
| **Admin-godkjennings-kø** | `Driftsko.tsx`-mønster (kø-stil) + `QuizTrakt.tsx` (tabell-stil) | Ny `Godkjennings-ko.tsx` med 3 faner (bilder/videoer/intervju) + SLA-varsler |
| Sentiment-AI | OpenAI | Ny tjeneste `survey-ai-evaluator.ts` |
| Samtykke-logging | `consent-log` | Nye consent-typer |
| Stjerne-skalaer | product_reviews-felt finnes | Vi gjenbruker IKKE — ny `survey_responses` med dynamisk `starScores{}` JSON |
| Gavekort-utstedelse | `discount_codes` | **`gift_cards`-tabellen mangler — kritisk** |
| Multi-front gavekort | `gift_card_designs.front_id` finnes (NULL = global) | Selve balanse/transaksjons-laget mangler |
| Admin-rapport-pattern | `QuizTrakt.tsx` (siste 50, A/B, eksport) | Ny `Tilfredshets-rapport.tsx` med per-undersøkelse-fane |
| Funksjon-bryter | Funksjonsbryter 2.0 | Ny feature `survey_builder` (gjelder hele systemet) |
| Drift-varsler | `dispatchAdHocAlert` | Bruke for "ny intervju-kandidat klar" og "negativ tilbakemelding krever oppfølging" |
| Trigger / scheduler | `drift-job-registry` (samme som review-requests) | Ny daglig jobb `survey-invitation-dispatcher` som leser triggers fra publiserte flyter |

### 6.1 Det største blokker-problemet (uendret fra v1)

**Multi-front gavekort-system må bygges først.** Tre alternativer som før:
- A) Bygg ekte system først (anbefalt)
- B) Bruk `discount_codes` som "interim gavekort" (begrensninger)
- C) Hybrid

Anbefaling: **A**, fordi vi nå skal bygge en gjenbrukbar bygger som vil bli brukt mange ganger fremover. Å bygge på et midlertidig discount-codes-fundament vil garantere at vi må refaktorere senere.

---

## 7. Juridisk (oppdatert) — ✓ Implementert (pre-publish-gate i bygger + vilkårs-side)

Identisk med v1. Hovedpunkter:

1. **Markedsføringsloven § 3** — incentivert testimonial krever "annonse"-merking
2. **Forbrukertilsynets veileder** — gjelder også vanlige kunder
3. **GDPR art. 7** — informert, eksplisitt, frivillig samtykke; rett til tilbaketrekk innen 30 dg
4. **Åndsverksloven § 104** — rett til eget bilde
5. **Bokføringsloven** — gavekort er forpliktelse, ikke kostnad ved utstedelse
6. **Skatt** — gavekort under 1 000 kr trygt; over kan utløse rapporteringsplikt
7. **Pressefrihet** — VG vil avslå forhåndsbetalte intervjuer som fremstår som PR-stunt

**Ny vurdering for byggeren**: hver publisert undersøkelse må gjennomgå en sjekkliste i admin før den kan publiseres:
- [ ] Har samtykke-tekstene blitt jurist-gjennomgått?
- [ ] Er belønnings-verdier under 1 000 kr (eller har vi rapporterings-rutine)?
- [ ] Er målgruppe-filteret 18+?
- [ ] Har vi vilkårs-side koblet til?

Sjekklisten er en hard pre-publish-gate i byggeren — kan ikke publiseres uten alle haker.

---

## 8. Anbefalt fasing (oppdatert) — ✓ Implementert (Fase 0–4 levert)

### Fase 0 (forutsetning) — 1-2 uker
- Bygg multi-front gavekort-balanse-system (`gift_cards`, `gift_card_transactions`, redemption-endepunkt)
- Verifiser at alle tre fronter (virena, vitapura, jerngryter) leser samme gavekort-tabell

### Fase 1 (motor) — 2-3 uker
- `Undersokelse-Bygger.tsx` med node-bibliotek (alle nodetyper i 3.3)
- Datamodell (alle tabeller i 3.6, inkl. `survey_open_offers` og `survey_approval_queue`)
- Storefront-renderer (`SurveyRunner.tsx`)
- AI-assistent (3 funksjoner) + `ai_prompt_templates`-tabell + admin-redigering
- Trigger-scheduler-jobb
- Pre-publish sjekkliste-gate
- Funksjon-bryter `survey_builder`

### Fase 1b (tilbake-komme + Min side) — 1 uke
- `survey_resume`-token + e-post-resume-flyt med påminnelser dag 7/14/21
- "Mine tilbud"-seksjon på Min side (alle 3 fronter)
- Status-visning til kunden ("venter godkjenning" / "godkjent" / "avvist")

### Fase 2 (admin-godkjenning) — 1 uke
- `Godkjennings-ko.tsx` med 3 faner (bilder, videoer, intervju)
- AI-flagg (AI-bilde-deteksjon, video-transkripsjon, innholds-flagg)
- SLA-varsler + drift-varsel ved opphopning
- Aktivitets-logg per element

### Fase 3 (første konkrete bruk) — 1 uke
- Bygg "Ditt Selskap tilfredshets-undersøkelse" gjennom byggeren
- Spørsmåls-bibliotek for alle 6 produkt-kategorier (4.1)
- Sentiment-bucket-evaluator
- E-post + SMS-templates på norsk
- Intervju-kandidat-flyt aktivert

### Fase 4 (rapportering og iterasjon) — 1 uke
- `Tilfredshets-rapport.tsx` per undersøkelse
- A/B-testing av invitasjons-emnefelt
- CSV/Excel-eksport
- Auto-flagg negative svar til support
- Sentiment-trender på dashbord

---

## 9. Åpne spørsmål til eier (uendret + utvidet)

1. **Komplett produkt-katalog**: bekreft listen i kapittel 2 og legg til ev. produkter jeg har gått glipp av (særlig Vita Woman-detaljer, øvrige Virena-produkter utenfor ansiktskremer)
2. **"Årsforbruk"-grense per produkt**: maks-verdi i kr?
3. **Gavekort-system**: bekreft alternativ A (bygg ekte system først)?
4. **Vilkår fra jurist**: når? Vi kan ikke lansere uten
5. **Pressekontakt**: er det etablert kontakt med VG eller andre?
6. **Hvem godkjenner UGC**: eier selv, eller delegert moderator-rolle?
7. **Frekvens per kunde**: maks 1 invitasjon per produkt per 12 mnd?
8. **18+ håndhevelse**: skal trinn 2/3 være eksplisitt 18+ med fødselsdato-bekreftelse?
9. **NY**: hvilke andre undersøkelser ser du for deg å lage etter den første? (kanselleringsårsak, leveranse-opplevelse, produkt-utvikling-research?) — påvirker hvor generisk byggeren må være.
10. **NY**: skal AI-assistenten kunne foreslå spørsmål på engelsk også, eller bare bokmål? (Virena har en del engelsk produktkopi)
11. **NY**: hvem skal ha tilgang til byggeren? Bare eier? Også markedsavdelingen? Trenger vi rolle-basert tilgang?
12. **NY**: Min side — finnes det en samlet "Min side" i dag på alle tre fronter, eller varierer det? Hvis det varierer, må vi standardisere først eller bygge én gang per front?
13. **NY**: hvem godkjenner i kø — bare eier, eller flere brukere? Hvis flere: trenger vi "tildelt til"-funksjon eller bare felles kø?
14. **NY**: SLA på godkjenning — hvor lenge kan en kunde maks vente før admin må svare? (Foreslår 7 dager, varsel ved 5+ ubehandlede over 3 dager.)

---

## 10. Forslag til neste steg

Brukeren ba om analyse, refleksjon og research. Anbefalt vei videre:

1. **Du svarer på de 14 åpne spørsmålene** (eller flagger de viktigste — vi kan starte med antagelser på resten).
2. **Vi bytter til Plan-modus** og lager prosjekt-tasker:
   - Task A: Multi-front gavekort-balanse-system (Fase 0)
   - Task B: Datamodell + bygger-skjelett (Fase 1, første halvdel)
   - Task C: Node-typer + storefront-renderer (Fase 1, andre halvdel)
   - Task D: AI-assistent + admin-template-redigering (Fase 1, AI-laget)
   - Task E: Tilbake-komme-flyt + Min side "Mine tilbud" (Fase 1b)
   - Task F: Admin-godkjennings-kø med 3 faner (Fase 2)
   - Task G: Ditt Selskap-undersøkelsen som første konkrete bruk (Fase 3)
   - Task H: Rapport, eksport, dashboard (Fase 4)
3. **Eventuelt på canvas først**: hvis du vil se 2–3 visuelle varianter av byggerens layout før vi bygger, kan jeg lage mockups på canvas. Spesielt nyttig for node-bibliotek og inspector-panel.

---

## 11. Implementeringsavvik og status (mai 2026 — etter implementasjon)

Hele systemet ble levert via 6 hoved-tasker + 3 oppfølgings-tasker. Alle E2E-tester passerer: `server/e2e/satisfaction-survey-flow.e2e.test.ts` har 10 testcases totalt (1 no-DB-fallback + 9 i DB-grenen — alle grønne). `bash scripts/run-tests.sh` viser 929/930 server + 124/124 storefront + 16/16 Hello-Front kontrakt-smoke; den ene gjenstående feilen er `income-forecast.integration.test.ts` som ikke er relatert til dette systemet.

### 11.1 Task → Fase-mapping

| Opprinnelig task (kapittel 10) | Levert som | Status |
|---|---|---|
| Task A — Multi-front gavekort-balanse | **#841** Gavekort-balanse-system | ✓ Merged |
| Task B + C — Datamodell + bygger + node-typer + storefront-renderer | **#842** Survey-bygger + renderer | ✓ Merged |
| Task D — AI-assistent + admin-template-redigering | **#843** AI-assistent (3 funksjoner + ai_prompt_templates) | ✓ Merged |
| Task E — Tilbake-komme-flyt + Min side "Mine tilbud" | **#844** Tilbake-komme + admin-godkjennings-kø | ✓ Merged |
| Task F — Admin-godkjennings-kø med 3 faner | **#844** (samme task som E — slått sammen) | ✓ Merged |
| Task G — Ditt Selskap-undersøkelsen | **#845** Ditt Selskap E2E satisfaction survey | ✓ Merged |
| Task H — Rapport, eksport, dashboard | **#846** Tilfredshets-rapport + A/B + eksport + support-handoff | ✓ Merged |
| (oppfølging) Påminnelses-e-post | **#850** Resend-påminnelser dag 7/14 | ✓ Merged |
| (oppfølging) Admin-dashboard-widget | **#851** TilfredshetWidget + sentiment-overlay | ✓ Merged |
| (oppfølging) Status-side for kunde | **#852** "Mine tilbud" status-visning på Min side | ✓ Merged |

### 11.2 Avvik fra opprinnelig forslag (alle bevisste)

1. **Sentiment-bucket forenklet:** Forslaget i kapittel 4.2 hadde en kompleks 5-bucket-evaluator (`veldig_positiv` / `positiv` / `nøytral` / `negativ` / `krever_oppfølging`) basert på NPS + stjerne-snitt + AI-sentiment. Faktisk implementasjon (Task #845) bruker en enklere graf-basert avgjørelse: `logic_negative` (overall ≤ 2) → negativ branch; `logic_very_positive` (overall ≥ 5) → veldig-positiv branch; ellers positiv. AI-sentiment-bucket-evaluatoren (`bucketFromScore`) finnes fortsatt i `survey-ai-evaluator.ts` for fritekst-klassifisering og brukes i rapport-aggregat (#846), men styrer ikke selve flyten — det gjør stjerne-tallet alene. Begrunnelse: enklere å forklare for ikke-teknisk eier, mer forutsigbart, lettere å teste. Eier kan fortsatt justere terskel-noder i byggeren senere.

2. **NPS-spørsmål i submit-API:** Forslaget hadde NPS som eget felt (`npsScore`). Faktisk implementasjon utvider eksisterende `starScores`-feltet til å akseptere `min(0).max(10)` (i stedet for `min(1).max(5)`) slik at NPS lagres som "stjerne med skala 0-10". Sparte oss en separat felt-validering uten å miste data.

3. **5-buckets bygger-flyt slått sammen til 3 grener:** Negativ branch får alltid `act_followup` (universalt 100 kr + `supportQueue=true`). Positiv branch deler videre i `5★ (full UGC + intervju)` og `3-4★ (kun bilde)`. Dette matcher etisk avklaring i kapittel 5.1 (større belønninger kun til de mest positive) men sparer oss et "nøytral" branch som i praksis hadde samme handling som "positiv 3-4★".

4. **AI-prescreening på UGC:** Forslaget i 3.9 nevnte AI-flagg som "ekstra info" til admin. Faktisk implementasjon (Task #844) går lenger: `prescreenImage` (gpt-4o vision JSON, returnerer 0-100 score + label "approve/needs_review/reject") + `prescreenVideoHeuristic` (filstørrelse + varighet-heuristikk) kjøres automatisk på alle innsendinger. Admin ser score + foreslått label, men gjør fortsatt manuell godkjenning (3-checkbox + reason-enum). Best-effort: feil i AI-kallet stopper aldri innsending.

5. **Drift-alert kategori utvidet:** Ny `survey_approval_backlog` AlertKind i `notifications/driftsko-alerts.ts` som fyrer når 5+ kø-rader er pending >3 dager. Matcher SLA-kravet i kapittel 3.9 ("Felles på alle faner").

6. **Feature-flagg-pakke:** Seed-skriptet (`scripts/seed-vita-pura-satisfaction-survey.ts`) aktiverer 4 flagg per Ditt Selskap-front: `survey_builder` + `survey_ai_assistant` + `gift_card_balance_system` + `vita_pura_satisfaction_survey_2026`. Forslaget nevnte bare ett samlet `survey_builder`-flagg — vi splittet for å kunne rulle ut byggeren uten AI, eller gavekort uten survey, osv.

7. **Spørsmåls-bibliotek:** Ny `survey_question_library`-tabell (Task #845) seeder 36 spørsmål (6 per kategori). Eier kan plukke fra dette i byggeren i stedet for å skrive nye spørsmål fra bunnen for hver undersøkelse. Forslaget nevnte ikke en egen tabell — vi la den til fordi 6 produkt-kategorier × variasjoner blir mange.

8. **Vilkår-side delegeres til template-front:** Forslaget hadde vilkårs-side som per-front-arbeid. Faktisk implementasjon utvider `artifacts/storefront-template/src/pages/Vilkar.tsx` med `:kind`-rute slik at `/vilkar/tilfredshets-undersokelse` rendrer dedikert tekst på alle 3 fronter uten kopiert kode.

9. **Resume-token holdes adskilt fra invitasjons-token:** Forslaget hadde "to token-typer" (kapittel 6, gjenbruks-tabell) — det leverte vi: `survey_resume:`-prefiks vs. survey-invitasjons-token. Test (`survey-resume-token.test.ts`) verifiserer at de to ikke er kompatible (5 grønne tester inkludert prefiks-isolasjon).

10. **Inntektsforskudd-overlay:** Sentiment-trend (90 dager) rendres som mini-linje under InntektsPrognose-grafen i admin-hjem. Forslaget hadde dette som "nice-to-have"; vi leverte det i Task #846 som del av rapport-pakken.

### 11.3 Hva som IKKE ble bygget (bevisst utsatt)

- **Manuell A/B-test-rapport-side** for tilfredshets-emnefelt — leverte data-laget (`subject_variant_key` + `message_id` + to-proporsjons-z-test API), men UI-en bruker dette innebygget i `TilfredshetsRapport.tsx` som tabell. Egen "A/B-historikk-side" finnes ikke separat — eier ba ikke om det.
- **AI-foreslå-spørsmål-fra-tidligere-svar** — Task #843 leverer "foreslå spørsmål per produkt-kategori", men ikke "lær fra hva tidligere kunder har svart for å foreslå nye spørsmål". Krever responses-aggregat over tid og er foreslått som follow-up #859 (venter).
- **Multi-undersøkelse-sammenligning** (kapittel 9, åpent spørsmål 9) — eier kan publisere flere undersøkelser, men kan ikke se "Ditt Produkt-undersøkelse vs. Alpha Man-undersøkelse"-overlapp i rapport-UI. Foreslått som follow-up #860 (venter).

### 11.4 Smoke-test-sjekkliste

Fortsatt aktuell — finnes i `replit.md` under "Task #845" → "Smoke-test-sjekkliste" (9 punkter, kjøres i rekkefølge etter deploy).
