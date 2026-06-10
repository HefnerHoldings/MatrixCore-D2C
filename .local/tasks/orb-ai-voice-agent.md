# Orb AI — Stemmebasert intelligent admin-assistent

## Visjon og kontekst

I dag finnes tre separate AI-chatgrensesnitt i admin (Kaptein, Command Center, Marketing Strategist), alle tekstbaserte og passive (de svarer kun når admin spør). Brukeren vil ha én samlet, stemmebasert AI-personlighet som:
- Er til stede i admin som en visuell "orb" (animert kule/sfære)
- Responderer primært via stemme (voice-to-voice), men kan bytte til tekst
- Handler proaktivt — varsler om feil, avvik og muligheter uten å bli spurt
- Husker preferanser og mønstre på tvers av samtaler (persistent minne)
- Kan utføre konkrete handlinger: generere innhold, oppdatere ordre, styre pipeline, sende varsler
- Forbedrer seg selv gjennom en "skills"-mekanisme der den lagrer lærte mønstre

Dette er **ikke** en AI som skriver og deployer kode autonomt — det er en intelligent operatørpanel som styrer alle eksisterende systemer via tale og tekst med full kontroll og bekreftelsesflyt.

## Done looks like

- En animert, flytende orb er alltid synlig i hjørnet av admin (lavt hjørne, kan minimeres)
- Klikker admin på orben, åpner det et tale+tekst-grensesnitt som pulserer når AI-en lytter eller snakker
- Admin sier "Hei Orb, hva skjedde i salg i dag?" og får et talt svar med nøkkeltall innen 3 sekunder
- Admin sier "Generer en artikkel om betakaroten og immunforsvaret" — Orb bekrefter og starter jobben, rapporterer når den er ferdig
- Admin sier "Vis meg alle ordre med høy svindelrisiko" — Orb navigerer til Svindel-fanen og presenterer resultatet
- Orb oppdager at innholdspipelinen har vært stoppet i 4 timer og varsler proaktivt med tale
- Orb husker preferanser: "Du pleier å se på svindel-rapporten først om morgenen — vil du se den nå?"
- Voice input via mikrofon (Web Speech API med OpenAI Whisper som fallback)
- Voice output via OpenAI TTS (`tts-1-hd`) med norsk stemme, streamet til nettleseren
- Tekst-chat modus er alltid tilgjengelig som alternativ eller supplement til stemme
- De tre eksisterende chatgrensesnittene (Kaptein, Command Center, Marketing) erstattes av én Orb
- Orb har tilgang til alle eksisterende handlingsverktøy + nye systemer listet nedenfor

## Arkitektur

### Frontend
- `OrbWidget.tsx` — animert sfære, CSS keyframes-animasjon (pulse, breathe, listen, speak)
- `OrbInterface.tsx` — ekspandert grensesnitt: waveform-visualisering, transkripsjon live, svar-tekst, handlingsbekreftelser
- Plassert som global overlay i `admin/index.tsx` — alltid tilgjengelig uavhengig av aktiv fane
- Bruker Web Speech API `SpeechRecognition` for kontinuerlig lytting (push-to-talk + hold-for-talk)
- Spiller av TTS-lyd via `<audio>` element, streamet fra backend

### Backend
- `server/routes/orb.ts` — ny primær chat-rute: `/api/orb/chat` (erstatter tre separate)
- `server/routes/orb-tts.ts` — `/api/orb/speak` streamer OpenAI TTS som audio/mpeg
- `server/routes/orb-transcribe.ts` — `/api/orb/transcribe` mottar audioblob → Whisper → tekst
- `server/orb-tools.ts` — utvidede tool-definisjoner (superset av eksisterende command-tools.ts)
- `server/orb-memory.ts` — memory management: lese/skrive til `orb_memory` DB-tabell

### Database: to nye tabeller
```
orb_memory (id, key, value, category, confidence, createdAt, updatedAt)
  — lagrer lærte preferanser, mønstre, shortcuts
  — eksempel: { key: "morning_routine", value: "sjekk svindel → salg → innhold", category: "workflow" }

orb_conversations (id, role, content, toolCalls, metadata, sessionId, createdAt)
  — vedvarende samtalehistorikk på tvers av sessions (siste 30 meldinger injiseres i context)
```

## Konkrete funksjoner

### 1. Orb-animasjon og tilstandsmaskinen
Fire visuelle tilstander med CSS-animasjon:
- **Idle**: svakt pulserende gull-orb (Ditt Produkt-farger)
- **Listening**: rask puls, blå ring rundt orben (mikrofon aktiv)
- **Thinking**: roterende partikler / spinner
- **Speaking**: waveform-visualisering, grønn ring

### 2. Voice I/O
- **Input**: Web Speech API `SpeechRecognition` med norsk locale (`nb-NO`)
- **Fallback**: Send audioBlob til `/api/orb/transcribe` (Whisper `whisper-1`)
- **Output**: `/api/orb/speak` kaller `openai.audio.speech.create` med `voice: "onyx"` (dyp, rolig), streamet tilbake
- Push-to-talk (hold Space) og auto-detect mode (VAD via RMS threshold)
- Tekst-transkripsjon vises live under orben mens admin snakker

### 3. Proaktiv overvåkning (Orb "watcher")
- Bakgrunnsjobb sjekker hvert 5. minutt (fra eksisterende scheduler-loop):
  - `job_queue` for stuck/failed jobs
  - Innholdspipeline: siste vellykket generering > 12 timer → advarsel
  - Orden-anomalier: > 3 nye svindelflagg siden sist sjekk
  - Annonsesynk: consecutive failures på Meta/Google
- Varslene lagres i `orb_notifications` og trigger en proaktiv tale-varsling neste gang admin åpner panelet
- Visst varsel-ikon på orben (rød prikk) når proaktive varsler venter

### 4. Persistent minne og skill-læring
Orb kan lagre og hente fra sin egen minne-database:
- Automatisk: etter hvert svar vurderer AI-en om den lærte noe nytt (bruker et kort refleksjonskall)
- Manuell: admin sier "Husk at vi aldri publiserer artikler på søndager" → lagres som preferanse
- Ved session-start injiseres de 10 mest relevante minnene i system-prompten
- "Skills": spesifikke handlingssekvenser admin har utført mange ganger kan benevnes og gjenkalles ("Kjør morgenrutinen")

### 5. Utvidet handlingsbibliotek
I tillegg til eksisterende command-tools.ts-verktøy legges til:
- `check_system_health`: henter job-queue status, scheduler-helse, feil siste time
- `restart_pipeline_job`: re-trigger en stuck content item
- `approve_content_batch`: godkjenne N innholdselementer med én kommando
- `block_customer`: svarteliste en kunde via fraud engine
- `run_seo_audit`: trigger `/api/admin/seo-audit` og presenter resultater
- `get_fraud_queue`: hent alle høyrisiko-ordre som venter på manuell godkjenning
- `export_segment_csv`: trigger CSV-eksport av et segment
- `update_pipeline_settings`: endre innholdsfrekvens, tone, automodus
- `read_memory` / `write_memory`: direkte minnehåndtering
- `summarize_day`: generere en daglig oppsummering på tvers av alle datapunkter

### 6. Konsolidering av eksisterende chatgrensesnitt
- `CommandChat.tsx` erstattes av `OrbInterface.tsx`
- Ruter fra Kaptein (`/api/admin/kaptein/*`) og Marketing AI (`/api/admin/marketing/ai/*`) samles i én `/api/orb/chat`-handler med kontekstparameter
- De separate chatboksene i Markedsføring- og Dashboard-seksjonene fjernes, Orb-widgeten er det eneste grensesnittet

## Selvforbedring — mekanismen

Orb kan ikke skrive eller deploye kode, men kan:
1. **Lære nye shortcuts**: Admin viser en sekvens (godkjenn innhold → sync Meta → sjekk svindel) — Orb navngir og lagrer sekvensen
2. **Kalibrere svarsatil**: Etter 10 samtaler evaluerer Orb sin egen responstil ("For lang? For teknisk?") og justerer lengde/tone-instruksjoner i sin system-prompt-seksjon i minnet
3. **Oppdage mønstre**: Orb merker at admin alltid sjekker svindel-fanen etter å ha logget inn → tilbyr proaktivt å vise den ved oppstart
4. **Integrere ny kunnskap**: Admin kan lime inn eller diktere ny informasjon ("Det nye produktet heter Royal Bronze, det er en selvbruner for ansikt...") → Orb lagrer dette i "brand knowledge"-seksjon og bruker det i all fremtidig innholdsgenerering

## Hva er IKKE inkludert (bevisste begrensninger)
- Ingen autonom kode-skriving eller deploy til produksjon
- Ingen tilgang til admin-passord eller betalingsinformasjon
- Ingen handlinger med permanent effekt (sletting, publisering) uten eksplisitt bekreftelse
- Ingen "real-time" lavlatens stemme (WebRTC/Twilio) — dette krever spesialinfrastruktur; 1-3 sek latens er akseptabelt

## Relevante filer
- `client/src/components/admin/CommandChat.tsx` (erstattes)
- `server/routes/command-chat.ts` (refaktoreres til orb.ts)
- `server/command-tools.ts` (utvides til orb-tools.ts)
- `server/kaptein-context.ts` (integreres i orb)
- `server/job-queue.ts`
- `server/scheduler/index.ts`
- `server/anthropic.ts` (OpenAI brukes for TTS + Whisper; Claude for chat-intelligens)
- `shared/schema.ts` (to nye tabeller)
- `client/src/pages/admin/index.tsx` (global Orb-widget plassering)
