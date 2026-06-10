# Tilpassbart dashboard og sanntidsoppdatering

## What & Why
Dashboardet har en fast layout som ikke kan tilpasses. Brukeren kan ikke flytte, skjule, eller omorganisere widgets. I tillegg bruker dashboardet polling (30-60 sek) i stedet for sanntidsoppdateringer, noe som gir forsinkelse og unødvendige requests.

## Done looks like
- **Tilpassbart dashboard:**
  - Hver widget/seksjon har et "øye"-ikon for å skjule/vise
  - Drag-and-drop for å omorganisere widgets (KPI-stripe, Handlinger, Ordrestatus, Trafikk, Trakt, Systemhelse)
  - Layout lagres per bruker i dashboard_settings
  - "Tilbakestill layout"-knapp gjenoppretter standardoppsettet
- **Sanntidsoppdateringer via WebSocket:**
  - Server sender hendelser via WebSocket: nye ordrer, statusendringer, nye besøkende, svindelvarsler
  - Dashboard-widgets oppdateres umiddelbart uten manuell refresh
  - Visuell "puls"-indikator viser at sanntidsdata er aktiv
  - Fallback til polling hvis WebSocket kobles fra
- Admin design-regler overholdes (stone palette, flat, ingen rounded-xl)

## Out of scope
- Egendefinerte widgets (kun omorganisering av eksisterende)
- WebSocket for andre admin-sider enn dashboard (kan utvides senere)
- Mobil drag-and-drop (kun desktop)

## Tasks
1. **WebSocket-infrastruktur** — Installer `ws`-pakken. Opprett WebSocket-server på httpServer i server/index.ts. Lag en sentral event-emitter (`server/websocket.ts`) med `broadcast(event, data)`. Koble til ordreflyt, tracking, og fraud-engine for å sende hendelser.
2. **WebSocket-klient** — Lag `useWebSocket` hook som kobler til serveren, håndterer reconnect, og eksponerer en event-listener. Integrer med React Query for å invalidere relevante queries ved mottatte hendelser.
3. **Dashboard layout-system** — Legg til `dashboardLayout` JSON-felt i dashboard_settings. Bruk en enkel grid-system der widgets kan vises/skjules og omorganiseres med drag-and-drop (bruk `@dnd-kit/core`). Lagre layout ved endring.
4. **Live-indikatorer** — Vis puls-ikon i dashboard-header når WebSocket er tilkoblet. Nye ordrer og hendelser animeres inn med en kort highlight-effekt.

## Relevant files
- `client/src/components/admin/DashboardTab.tsx`
- `server/index.ts:1-30`
- `client/src/lib/queryClient.ts`
- `server/routes/orders.ts:284-320`
- `server/routes/analytics.ts`
