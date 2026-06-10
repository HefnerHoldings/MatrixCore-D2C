# Oppgradering av Orb-assistenten

## What & Why
Orben vår har allerede stemme, tekst, navigasjon, fremheving, varsler og minne — men sammenlignet med "Dira"-analysen mangler den flere ting som gjør forskjellen mellom "chatbot i hjørnet" og "kollega på pulten": slash-kommandoer, hurtigtaster, fokusmodus, sidespesifikke forslag, snarveier til nylige handlinger og en roligere drømme-tilstand. Denne oppgaven samler disse forbedringene til én sammenhengende oppgradering slik at admin kan nå handlinger og innsikt med ett tastetrykk i stedet for å skrive naturlig språk hver gang.

## Done looks like
- Skriver man `/` i chatten åpnes en meny med kommandoer (minst: `/brief`, `/fokus`, `/hjelp`, `/clear`, `/dnd1`, `/dnd4`, `/dndoff`, samt navigasjon som `/dashboard`, `/kunder`, `/innhold`, `/markedsforing`, `/analyse`, `/system`). Pil opp/ned, Tab og Enter navigerer og velger forslag; Esc lukker menyen uten å lukke chatten.
- `Cmd/Ctrl+K` åpner/lukker chat-panelet uansett hvor i admin man er. `Cmd/Ctrl+Shift+K` starter stemmeopptak direkte uten å åpne panelet. Esc lukker chatten (men respekterer aktiv slash-meny).
- "Ikke forstyrr" kan slås på via slash-kommando eller en knapp i chatten, vises som et lite månemerke nederst på orb-kulen, demper proaktive varsler (notifikasjons-pollingen viser dem ikke før DnD utløper) og overlever sideoppdatering frem til tidspunktet det er satt til.
- Når chatten åpnes på en tom samtale ser admin 3–5 sidespesifikke forslag (basert på `activeTab`/`expandedView`) som starter spørsmålet med ett klikk, samt opptil 6 av deres egne nylig brukte slash-kommandoer som snarveier.
- Orben går inn i en rolig "drømme"-tilstand etter lengre inaktivitet (≥ 2 minutter uten interaksjon og uten åpen chat), og våkner umiddelbart ved hover, klikk eller hurtigtast.
- Hint-teksten under orben oppdateres slik at den også lærer bort `Cmd+K` for chat, slik at hurtigtasten faktisk er oppdagbar.
- Alt over fungerer både når orben er i tekst-modus og live-modus, og bryter ikke eksisterende stemme-, navigasjons- eller fremhevings-oppførsel.

## Out of scope
- Innebygd presentasjons-/opplæringsmodus (`presentationModes.ts`, "Q&A-pause", typewriter-modus, automatisk demonstrasjon med klikk og scroll) — egen oppgave senere.
- Visualiseringer / mini-charts inne i chat-meldingene.
- Strømming av stemme-svar via SSE (vi bruker allerede WebSocket-realtime).
- Endringer i selve OpenAI-prompten / personlighetstonen utover å la den vite om DnD-status og nye kommandoer.
- Nye proaktive regler for når varsler skal pushes — vi endrer bare hvordan de undertrykkes når DnD er aktivt.

## Steps
1. **Slash-meny i chat-input** — Bygg en autocomplete-meny som dukker opp når brukeren skriver `/` først i input. Menyen viser kommandoer med kort beskrivelse, støtter Pil opp/ned/Tab/Enter for navigering og Esc for å lukke. Definer kommandolisten ett sted og del den mellom menyen og kommando-håndteringen.

2. **Kommando-håndtering** — Når en slash-kommando sendes (Enter i menyen eller skrevet og sendt), tolk den lokalt før den ev. går til AI-en: navigasjons-kommandoer kaller `onNavigate`, `/clear` tømmer meldinger og sessionId, `/brief` og `/fokus` sender en kort, forhåndsdefinert prompt til `/api/orb/chat`, `/hjelp` viser en innebygd hjelpetekst, og `/dnd*`-kommandoene oppdaterer DnD-tilstand. Lagre hver brukt kommando i en "nylig brukt"-liste (maks 6, lokalt).

3. **Globale hurtigtaster** — Utvid eksisterende keydown-listener i `OrbWidget.tsx` til å håndtere `Cmd/Ctrl+K` (toggle isOpen/isMinimized), `Cmd/Ctrl+Shift+K` (start stemmeopptak via eksisterende `handleVoiceStart`) og `Esc` (lukk chat hvis åpen og slash-meny ikke er aktiv). Pass på at de ikke trigges når brukeren skriver i et input-felt utenfor orben.

4. **"Ikke forstyrr"-modus** — Legg til DnD-state i `OrbWidget.tsx` med utløpstidspunkt persistert i `localStorage`. Når aktiv: skip oppdatering av `notifications`/`showNotificationDot` i polling-loopen og vis et lite måne-merke på orb-kulen (CSS-klasse i `OrbWidget-panel.tsx` / `OrbWidget-canvas.tsx`). Slash-kommandoene `/dnd1`, `/dnd4`, `/dndoff` setter/fjerner tilstand. Vis gjenstående tid i chat-headeren når aktiv.

5. **Sidespesifikke forslag og snarveier i tom-tilstanden** — Lag en kartlegging fra `activeTab` (+ `expandedView` der relevant) til 3–5 forslag (f.eks. på `dashboard`: "Gi meg en kort brief for i dag", "Hva haster nå?"). Vis dem som klikkbare chips i `OrbChatPanel` når `messages.length` kun inneholder hilsenen, sammen med opptil 6 chips for nylig brukte slash-kommandoer fra step 2. Klikk fyller input eller sender direkte.

6. **Drømme-tilstand** — Legg til en ny `OrbState`-variant `"dreaming"` (eller en boolsk `isDreaming` ved siden av eksisterende state). Aktiver etter ≥ 2 minutter uten interaksjon, uten åpen chat og uten pågående lyd; deaktiver umiddelbart ved hover, pointer-down, hurtigtast eller åpning av chat. Tegn en roligere variant i `OrbWidget-canvas.tsx` (mørkere palett, langsomme stjerner) og oppdater `STATE_CFG`/`glowColor` deretter.

7. **Oppdatert hint-tekst og dokumentasjon** — Endre teksten "trykk · hold · ×2 chat" i `OrbWidget-panel.tsx` til å også nevne `Cmd+K` (norsk: noe à la "trykk · hold · ×2 · ⌘K"). Oppdater `getGreeting`/hjelpetekst slik at `/hjelp` lister tilgjengelige kommandoer og hurtigtaster.

## Relevant files
- `client/src/components/admin/OrbWidget.tsx`
- `client/src/components/admin/OrbWidget-panel.tsx`
- `client/src/components/admin/OrbWidget-canvas.tsx`
- `client/src/components/admin/OrbWidget-types.ts`
- `client/src/components/admin/OrbWidget-realtime.tsx`
- `client/src/components/admin/OrbHighlightOverlay.tsx`
- `server/routes/orb.ts`
- `server/orb-memory.ts`
