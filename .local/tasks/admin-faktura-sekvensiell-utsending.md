# Send faktura sekvensielt til alle aktive mottakere

## What & Why

I dag åpner «Send via e-post» i `FakturaPdfMal` en modal som kun sender til én mottaker — kunden på fakturaen (Anna Bergersen). Men `FakturaAbo` har en egen liste over interne fakturamottakere (Silje, Marius, Henrik) — disse skal også få fakturaen for regnskapsformål, og mockupen ignorerer dem helt.

Vi vil utvide modalen slik at brukeren kan velge én eller flere mottakere og sende til dem sekvensielt med en kort pause mellom hver utsending. Sekvens (ikke parallell) gir tre fordeler:

1. **Mottaker-vennlig**: Mailservere flagger ofte "burst" av identiske vedlegg sendt på samme millisekund som spam — særlig når flere mottakere ligger på samme domene (`@royal-tan.no`). En ~400 ms pause mellom utsendinger ser ut som menneskelig oppførsel.
2. **Synlig progresjon**: Brukeren ser «Sender til Marius (2/4)…» under utsendingen i stedet for én lang spinner uten feedback.
3. **Stoppbar ved feil**: Hvis én adresse feiler, kan vi vise nøyaktig hvilken som feilet og la brukeren prøve på nytt med kun de gjenværende.

## Done looks like

- I send-modalen vises en seksjon «Mottakere» med:
  - Kunden på fakturaen (Anna Bergersen) som valgt-by-default.
  - De aktive (`paa: true`) faktura-mottakerne fra `FakturaAbo` (Silje, Marius, Henrik) som avhukingsbare rader. Default ON for de som er `paa: true` med `type: "Faktura"`.
  - Kvitterings-mottakere (`type: "Kvittering"`) listes ikke (faktura ≠ kvittering).
  - Brukeren kan haket av/på hver mottaker. Knappen disables hvis ingen er valgt.
- Send-knappen viser dynamisk tekst: «Send faktura» når 1 mottaker er valgt, «Send til {n} mottakere» når flere.
- Klikk på Send sender én og én med ~400 ms pause mellom hver. Mens utsending pågår:
  - Backdrop og Esc er låst (som i dag).
  - Modalen viser progresjon: «Sender til {navn} ({i}/{total})…» med en liten progress-bar/teller.
  - Hver vellykket utsending logges som egen `epost-sendt`-hendelse i `fakturaHendelser` (slik at hendelses-panelet og badge-en i `FakturaAbo` viser én linje per mottaker, ikke én samlet linje).
- Når alle er sendt: modalen lukkes, suksess-toast «Faktura sendt til {n} mottakere» med fall-back til den gamle teksten («PDF sendt til {epost}.») når kun én mottaker.
- Hvis én utsending feiler:
  - Sekvensen stopper.
  - Modalen viser feilmeldingen og hvilke som er sendt (✓), hvilken som feilet (✗) og hvilke som gjenstår.
  - Brukeren får velge «Prøv på nytt» (kjører kun de feilede + gjenstående) eller «Avbryt».
  - De som ble sendt før feilen får sine hendelser logget — feilet utsending logges ikke som hendelse.

## Out of scope

- Faktisk e-post-utsending eller integrasjon mot Resend/SMTP — det forblir mock med `setTimeout`.
- Redigering av e-post-mal eller egendefinert melding (var en separat task #144 som ble arkivert).
- Lagring av mottakerlisten — vi bruker `fakturaMottakere`-arrayet som «sannhet», ingen persisting av valg.
- Vise individuell status per mottaker etter utsending er ferdig (vi viser kun under utsending; etter at modal lukkes ser brukeren resultatet i hendelses-panelet).

## Steps

1. **Flytt mottaker-listen til delt modul** — `fakturaMottakere`-arrayet er hardkodet inni `FakturaAbo.tsx` i dag. Flytt til en ny delt fil (f.eks. `fakturaMottakere.ts` ved siden av `fakturaHendelser.ts`) som eksporterer både typen og arrayet, slik at både `FakturaAbo` og `FakturaPdfMal` (via `SendEpostModal`) leser fra samme kilde.

2. **Utvid SendEpostModal** — Modalen tar nå inn både kunden (som default-mottaker) og listen over interne fakturamottakere. Vis dem som checkbox-rader. Beholder fortsatt den eksisterende «overstyr e-post»-input som påvirker kunde-raden (slik at brukeren kan rette adressen før utsending).

3. **Sekvensiell utsendings-loop** — Erstatt enkelt-`setTimeout` med en async loop som itererer mottakerne, viser «Sender til {navn} ({i}/{total})…»-state, kaller `appendHendelse` etter hver vellykket utsending, og venter ~400 ms mellom hver. Behold den eksisterende ~700–900 ms «mock-latency» per utsending så det føles realistisk.

4. **Feilhåndtering med retry** — Hvis loopen feiler (mock kan introdusere en sjelden feil — f.eks. en hardkodet "fail-if-epost-inneholder-ord"-regel for å demonstrere flyten), vis hvilke som ble sendt/feilet/gjenstår og en «Prøv på nytt»-knapp som kjører de gjenstående.

5. **Tilpass suksess-toast** — Når flere mottakere: «Faktura sendt til {n} mottakere» og dropp adresse-detaljene. Når kun én: behold dagens tekst med adressen.

6. **Hendelses-tekst per mottaker** — Hver `appendHendelse`-kall bruker en tekst som skiller mottakere: «Sendt til {navn} ({epost})» eller «Sendt til {epost}» når navn ikke er kjent. Da viser hendelses-panelet og pill-badgen i `FakturaAbo` én linje per mottaker — som er hele poenget med sekvens-loggen.

## Relevant files

- `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/FakturaPdfMal.tsx:30-252,490-625`
- `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/FakturaAbo.tsx:55-89,270-285`
- `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/fakturaHendelser.ts`
