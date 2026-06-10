# Storefront live-chat-widget (I)

## What & Why
Vi har admin-innboks, knowledge-base, Orb auto-svar, CSAT-pakke og DM-adaptere. Det som mangler er den faktiske live-chat-widgeten som sluttkunder kan starte fra storefront-fronter (Ditt Produkt, Ditt Selskap, og fremtidige kunder).

## Done looks like
- Floating chat-bubble i nedre høyre på alle storefronts (kan toggles av/på pr. front)
- Sluttkunde kan starte samtale, beskjeder havner i samme Helpdesk-innboks som e-post/DM
- Orb svarer først (knowledge-base + AI), eskalerer til agent ved behov
- Real-time-svar via SSE/WebSocket, fallback til polling
- Vedlegg-støtte (bilde), session-persistens på tvers av page-reload
- Tilgjengelig (WCAG AA), keyboard-navigerbar, fungerer på mobil
- Branding pr. front (farger, logo, åpningstider-melding)

## Out of scope
- Voice/video-chat
- Co-browsing
- Standalone mobil-SDK (Drop-in-bundle dekker web)

## Steps
1. **Widget-komponent** — Bygg som modul i drop-in-bundle (A4) så den kan brukes både i interne storefronts og hos eksterne via `<script>`.
2. **Backend chat-session** — Ny `helpdesk_chat_sessions`-tabell koblet til ticket, anonym session-token, WS-kanal.
3. **Orb-integrasjon** — Første-svar kommer fra Orb med knowledge-base-lookup, eskalering via knapp eller agent-tilgjengelighet.
4. **Real-time-transport** — SSE primært, WebSocket-oppgradering ved tilgjengelighet.
5. **Branding-konfig** — Pr. front i `fronts.settings.chat`: farger, åpningstider, velkomst-melding, agent-avatar.
6. **Tilgjengelighet + responsive** — WCAG AA-pass, full keyboard, screen-reader-labels, mobile bottom-sheet.
7. **Admin-overstyring** — Innboks får live-indikator når en sluttkunde er aktiv i widget, lar agent ta over fra Orb mid-samtale.

## Relevant files
- `server/services/helpdesk/`
- `client/src/pages/admin/_shell/nettbutikk/HelpdeskInnboks.tsx`
- `server/routes/storefront-chat-widget.ts`
- `artifacts/storefront-template/`
