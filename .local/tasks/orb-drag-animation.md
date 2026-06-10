# Orb AI — Draggbar + Forbedret Animasjon

## What & Why
Gjøre Orb-widgeten draggbar slik at brukeren kan plassere den hvor som helst på skjermen, og kraftig forbedre animasjonen med dypere 3D-effekt, flytende tilstandsoverganger, og responsiv bevegelse. Orben skal også kunne bevege seg av seg selv for å trekke oppmerksomhet eller nærme seg relevante UI-elementer.

## Done looks like
- **Draggbar:** Brukeren kan dra orben til hvilken som helst posisjon på skjermen med mus eller touch. Orben husker siste posisjon via localStorage. Chat-panelet følger orben og tilpasser retning (åpner oppover/nedover og venstre/høyre basert på posisjon).
- **Snap-to-edge:** Når orben slippes, glir den mykt til nærmeste skjermkant (valgfritt — kan deaktiveres).
- **Autonom bevegelse:** Orben kan flytte seg selv til et bestemt punkt (f.eks. ned til en KPI som diskuteres, eller opp til varsler). Bevegelsen er myk og naturlig med spring-fysikk.
- **Forbedret animasjon:**
  - Dypere 3D-følelse med flere partikkellag i ulik dybde (parallakse)
  - Flytende fargeoverganger mellom tilstander (ikke brå skift) via interpolasjon
  - "Breathing" effekt der orben pulserer i takt med lydnivå under tale
  - Partikler som reagerer på drag (dras med og "setter seg" på plass)
  - Glød-effekt som tilpasser seg til bakgrunnsfargen
  - Subtil rotasjonseffekt som gir følelse av sfære i bevegelse
- **Drag-gester skilles fra tap/hold:**
  - Kort drag (<10px) = tap (starter stemme)
  - Lang drag = flytt orben
  - Dobbelttrykk = åpne/lukke chat
  - Hold = push-to-talk

## Out of scope
- Realtime voice (egen oppgave)
- Nye verktøy (egen oppgave)
- UI-fremheving (egen oppgave)

## Tasks
1. **Draggbar posisjonering** — Implementer useDraggableOrb hook med pointer events. Skille mellom drag og tap via bevegelses-terskel (10px). Lagre posisjon i localStorage. Beregn chat-panel plassering dynamisk basert på orb-posisjon (hvilken kvadrant av skjermen). Hold orben innenfor viewport-grenser.

2. **Snap-to-edge** — Når pointer slippes etter drag, animer orben til nærmeste skjermkant med spring-animasjon (ease-out). Behold vertikal posisjon, juster kun horisontalt til venstre eller høyre kant med padding.

3. **Autonom bevegelse** — Eksponér en `moveOrbTo(x, y)` funksjon som OrbWidget publiserer via React context eller callback prop. Animerer orben til angitt posisjon med spring-fysikk (framer-motion style men uten ekstra avhengighet — bruk requestAnimationFrame med spring-formel). Backend kan trigge dette via chat-respons med et nytt `orbPosition`-felt.

4. **Forbedret Canvas-animasjon** — Oppgrader OrbCanvas-komponenten: (a) Legg til 3 partikkellag i ulik dybde for parallakse, (b) Bruk HSL-interpolasjon for myke fargeoverganger mellom tilstander, (c) Legg til lydnivå-reaktiv pulsering via AnalyserNode når audio spilles, (d) Partikler som følger drag-retning med treghetseffekt, (e) Subtil 3D-rotasjon via perspektivforvrengning av partikkelbanene.

5. **Chat-panel reposisjonering** — Chat-panelet åpnes i retning vekk fra nærmeste skjermkant. Hvis orben er nede til høyre (standard) åpnes panelet opp og til venstre. Hvis orben er oppe til venstre, åpnes panelet ned og til høyre. Jevn animasjon ved åpning/lukking.

## Relevant files
- `client/src/components/admin/OrbWidget.tsx:74-339`
- `client/src/components/admin/OrbWidget.tsx:376-1108`
