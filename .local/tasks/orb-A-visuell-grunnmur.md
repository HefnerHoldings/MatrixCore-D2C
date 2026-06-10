# Orb visuell grunnmur og halo

## What & Why
Orb-widgeten er teknisk solid, men neon-tilstandsfargene (himmelblå, fuchsia, emerald) bryter med MatrixCore-luksuspaletten og gjør orben mindre profesjonell. Den er også vanskelig å se på lyse paneler. Vi erstatter tilstandsfargene med dempede premium-varianter, legger til en ambient halo-ring rundt svermen som gir periferi-syn, og introduserer en ny `alert`-tilstand for kritiske hendelser.

## Done looks like
- Tilstandsfargene føles som del av samme merke som resten av admin (varm bronse, champagne, salvie, burgunder) — ingen tilstand er neon eller "chat-bot-aktig".
- En myk halo-ring lever utenfor selve sværmen. I idle er den nesten usynlig. Når severity øker pulser den langsomt og kan sees i øyekroken uten at man må fokusere på orben.
- Ny tilstand `alert` finnes med dempet burgunder, brukes sjelden, og leverer et tydelig signal når den vises.
- Canvas tegner halo uten å falle under 60 fps på maks-størrelse (3500 prikker, DPR 2).
- `prefers-reduced-motion` respekteres fortsatt — halo blir statisk i den modusen.

## Out of scope
- Endringer i hvilke hendelser som faktisk trigger hvilken tilstand (det skjer i integrasjons-tasken).
- Tilkobling til notification-API eller event-buss (egne tasks).
- Endringer i panel-UI (chat-boblene, knappene). Kun orb-objektet selv.

## Steps
1. **Premium-palett** — Bytt `STATE_CFG`-fargene for `listening`/`thinking`/`speaking` til luksus-varianter forankret i admin-temaet, og legg til ny `alert`-tilstand med burgunder + lav glow.
2. **Halo-render** — Tegn en tynn ekstern ring utenfor `ringR` med konfigurerbar `haloIntensity` (0–1) og `haloPulseHz`. I idle står den lavt, ved høy severity pulser den taktfast.
3. **Halo-API på canvas** — Eksponer to nye refs (`haloIntensityRef`, `haloSeverityRef`) slik at OrbWidget senere kan styre halo uten ekstra re-render. Default-verdier holder dagens utseende ved første mount.
4. **Tester** — Visuelt smoke-test alle fem tilstander + alert i admin (open orb, trigger hver state). Kjør `npm run check` for å fange typefeil.

## Relevant files
- `client/src/components/admin/OrbWidget-canvas.tsx`
- `client/src/components/admin/OrbWidget-types.ts:7-78`
- `client/src/index.css`
