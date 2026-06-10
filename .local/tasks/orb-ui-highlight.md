# Orb AI — UI-fremheving og Visuell Veiledning

## What & Why
Gi Orb evnen til å visuelt fremheve (highlighte) UI-elementer den snakker om. Når Orb forklarer noe — f.eks. "konverteringsraten din har falt 12% siste uke" — skal den kunne markere det aktuelle KPI-kortet, grafen eller tabellraden med en pulserende ramme slik at brukeren umiddelbart ser hva som diskuteres. Orben kan også bevege seg mot det fremhevede elementet.

## Done looks like
- **Fremhevingsoverlay:** Et gjennomsiktig overlay-lag over hele admin-panelet (pointer-events: none) som kan tegne pulserende rammer rundt valgte elementer
- **data-orb-id attributter:** Viktige UI-elementer (KPI-kort, grafer, tabeller, navigasjonselementer, knapper) får et `data-orb-id` attributt som Orb kan referere til
- **Highlight-kommando fra AI:** Orbs chat-respons kan inneholde et `highlights`-felt med liste over element-IDer som skal fremheves. Frontenden finner elementene via `data-orb-id` og tegner rammer rundt dem.
- **Pulserende animasjon:** Rammen pulserer 3-4 ganger med gull-farge (Ditt Produkt-merkevare), deretter forsvinner den automatisk etter 5 sekunder
- **Orb beveger seg mot elementet:** Når et element fremheves, flytter orben seg mot det (bruker autonom bevegelse fra drag-oppgaven)
- **Sekvensielle fremhevinger:** Orb kan fremheve flere elementer i sekvens — f.eks. "Først, se på inntekten her [fremhev], og så sammenlign med konverteringsraten [fremhev]"
- **Scroll-til-element:** Hvis elementet ikke er synlig, scroller admin-panelet automatisk til det før fremhevingen tegnes
- **Fungerer i både tale- og tekst-modus**

## Out of scope
- Peker/klikke på elementer for brukeren (kun visuell veiledning)
- Tooltip/popover-forklaringer ved fremhevede elementer
- Interaktiv tur/walkthrough-system

## Tasks
1. **Highlight overlay-komponent** — Opprett OrbHighlightOverlay-komponent som rendres som et fast overlay (position: fixed, inset: 0, pointer-events: none, z-index: 9998 — under orben). Bruker en liste av elementreferanser og tegner pulserende gull-rammer rundt dem via getBoundingClientRect. Ramme-animasjon med CSS keyframes (3 pulser, fade out).

2. **data-orb-id system** — Definer et sett av standard orb-IDer og legg dem til i admin-panelet: KPI-kort (orb-kpi-revenue, orb-kpi-orders, orb-kpi-conversion, etc), navigasjonselementer (orb-nav-salg, orb-nav-innhold, etc), hovedgrafer (orb-chart-trend, orb-chart-funnel), og nøkkeltabeller (orb-table-orders, orb-table-articles). Dokumentér alle IDer.

3. **AI highlight-integration** — Utvid Orbs backend-respons med et valgfritt `highlights`-felt (array av {orbId, delay?, duration?}). Legg til instruksjoner i system-prompten om at Orb kan bruke highlights for å peke på relevante UI-elementer. Frontenden parser highlights og trigger overlay-komponenten med riktige elementer og timing.

4. **Scroll og timing** — Når et element skal fremheves: (a) scroll elementet inn i viewport via scrollIntoView({behavior: smooth}), (b) vent 300ms, (c) aktiver pulserende ramme. For sekvensielle fremhevinger: vis dem med konfigurerbar forsinkelse mellom hvert element.

5. **Kobling til orb-bevegelse** — Når et element fremheves, send orbPosition-melding slik at orben beveger seg mot elementet (krever at drag-oppgaven er ferdig). Fallback: hvis orben ikke kan bevege seg, vis kun rammen uten orb-bevegelse.

## Relevant files
- `client/src/components/admin/OrbWidget.tsx`
- `client/src/pages/admin/index.tsx`
- `server/routes/orb.ts`
- `server/orb-tools.ts`
