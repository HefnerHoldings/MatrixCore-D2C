# MatrixCORE — Forskningsrapport: Verktøy og Muligheter

**Dato:** 11. april 2026  
**Formål:** Analyse av de 6 planlagte oppgavene (#36–#41), tilgjengelige verktøy, teknisk kompleksitet, og anbefalte tilnærminger.

---

## Systemstatus (nåværende)

| Metrikk | Verdi |
|---------|-------|
| Admin-filer | 126 filer |
| Admin-kodelinjer | 72 877 |
| Største frontend-fil | AdCreativeStudioTab.tsx (1 890 linjer) |
| Største backend-fil | intelligence.ts (1 859 linjer) |
| API-endepunkter | ~107 |
| React-versjon | 19.2.0 |
| Sanntidsmønster | Polling (30-60 sek via React Query) |
| WebSocket-pakke | `ws` v8.18 allerede installert (men ikke i bruk) |
| PDF-verktøy | `puppeteer` v24 allerede installert |
| Kommandopalett | `cmdk` v1.1 allerede installert |
| Drag-and-drop | Ikke installert |

---

## Oppgave #36: Global søk (Cmd+K)

### Analyse
- `cmdk` (Command Menu) er **allerede installert** og har en ferdig `CommandDialog`-komponent i `client/src/components/ui/command.tsx`
- Admin-navigasjonen er definert i `mainNavItems` og `SECTION_SUB_ITEMS` — disse kan direkte gjenbrukes som søkebare elementer
- Det trengs ett nytt API-endepunkt for å søke i ordrer, artikler og kunder

### Verktøy og tilnærming

| Komponent | Verktøy | Status |
|-----------|---------|--------|
| UI-dialog | `cmdk` + Radix Dialog | Allerede installert |
| Keyboard shortcut | Native `addEventListener` | Ingen pakke nødvendig |
| Søke-API | Drizzle ORM `ilike` queries | Eksisterende infrastruktur |
| Debounce | `use-debounce` eller manuell | Enkel implementering |

### Kompleksitet: **Lav-Middels**
- Estimat: 3-4 timer
- Risiko: Minimal — bruker eksisterende cmdk-primitiv
- Avhengigheter: Ingen

### Anbefaling
Bruk `CommandDialog` fra cmdk direkte. Navigasjonsresultater filtreres lokalt (umiddelbart), data-resultater hentes via API med 300ms debounce. Gruppér resultater: Navigasjon → Ordrer → Artikler → Kunder.

---

## Oppgave #37: Varslingssentral

### Analyse
- Det finnes allerede et `orb_notifications`-system i databasen som brukes av Orb-widgeten
- `action-items` API-et aggregerer allerede fraud-holds, article-reviews, og draft-plans
- Badge-cache med 30-sek TTL finnes allerede i intelligence.ts
- Utfordringen er å samle alle hendelseskilder i ett system

### Verktøy og tilnærming

| Komponent | Verktøy | Status |
|-----------|---------|--------|
| Database-tabell | Drizzle + PostgreSQL | Ny tabell `admin_notifications` |
| API | Express routes | 3-4 nye endepunkter |
| UI (bjelle + dropdown) | Radix Popover + Badge | Eksisterende komponenter |
| Automatisk generering | Hooks i ordreflyt + scheduler | Modifikasjon av eksisterende kode |

### Kompleksitet: **Middels**
- Estimat: 5-6 timer
- Risiko: Middels — krever hooks i flere deler av kodebasen (ordrer, fraud, innhold, scheduler)
- Avhengigheter: Ingen

### Anbefaling
Gjenbruk mønsteret fra `orb_notifications`, men med en mer generell tabell. Opprett en `notifyAdmin(type, title, message, link)` hjelpefunksjon som kan kalles fra hvor som helst i server-koden. Start med 4 varseltyper: fraud_alert, order_failed, content_ready, goal_reached.

---

## Oppgave #38: Batch-operasjoner og fortryd

### Analyse
- OrdersTab (1 599 linjer) bruker en standard tabell uten checkbox-kolonne
- Artikkelsletting bruker `DELETE` fra databasen — ingen soft-delete
- Drizzle støtter `inArray` for bulk-oppdateringer
- Det finnes allerede toast-infrastruktur (Radix Toast)

### Verktøy og tilnærming

| Komponent | Verktøy | Status |
|-----------|---------|--------|
| Checkbox-kolonne | HTML checkbox + React state | Ingen pakke nødvendig |
| Floating action bar | Tailwind + Framer Motion | Eksisterende |
| Bulk-API | Drizzle `inArray` | Eksisterende ORM |
| Soft-delete | `deletedAt` kolonne | Skjema-endring |
| Undo-toast | Radix Toast med action-knapp | Eksisterende |

### Kompleksitet: **Middels**
- Estimat: 5-6 timer
- Risiko: Middels — OrdersTab er stor (1 599 linjer), og soft-delete krever endring i alle artikkel-queries
- Avhengigheter: Ingen

### Anbefaling
Batch-operasjoner: Legg til en `selectedIds` state og en floating bar som vises ved seleksjon. API-et bør returnere { success: number, failed: number, errors: string[] }.

Soft-delete: Legg til `deletedAt` timestamp. Alle eksisterende `WHERE`-klausuler for artikler må oppdateres med `AND deletedAt IS NULL`. Bruk en 8-sekunders toast med "Angre"-knapp som kaller en gjenopprett-endpoint.

---

## Oppgave #39: Tilpassbart dashboard og WebSocket

### Analyse
- `ws` (WebSocket) er **allerede installert** men ikke konfigurert
- DashboardTab (1 816 linjer) bruker polling via React Query (refetchInterval: 30-60 sek)
- `httpServer` opprettes i server/index.ts — WebSocket kan kobles direkte til denne
- Drag-and-drop er **ikke installert** — trenger ny pakke

### Verktøy og muligheter

| Komponent | Alternativ 1 | Alternativ 2 | Anbefaling |
|-----------|-------------|-------------|------------|
| **WebSocket** | `ws` (allerede installert) | `socket.io` | **`ws`** — allerede installert, lettere, ingen ekstra overhead |
| **Drag-and-drop** | `@dnd-kit/core` | `react-beautiful-dnd` | **`@dnd-kit/core`** — moderne, vedlikeholdt, headless, React 19-kompatibel |
| **Layout-lagring** | `dashboard_settings` JSON-felt | Ny tabell | **JSON-felt** — dashboard_settings finnes allerede |

### WebSocket-arkitektur

```
Server (ws)                         Client (useWebSocket hook)
┌──────────────────────┐           ┌──────────────────────┐
│ broadcast(event, data) │ ──ws──▶ │ onMessage → dispatch  │
│                      │           │ invalidateQueries()   │
│ Kilder:              │           │                      │
│ - Ordre (ny/endret)  │           │ Reconnect med backoff │
│ - Fraud-flagg        │           │ Fallback → polling    │
│ - Tracking (live)    │           └──────────────────────┘
│ - Pipeline-status    │
└──────────────────────┘
```

### Kompleksitet: **Høy**
- Estimat: 8-10 timer
- Risiko: Høy — WebSocket krever ny infrastruktur + reconnect-logikk + fallback. Dashboard-omorganisering berører en 1 816-linjer fil.
- Avhengigheter: Ingen, men bør gjøres etter enklere oppgaver

### Anbefaling
**Fase 1 (WebSocket):** Opprett `server/websocket.ts` med en `broadcast(type, payload)` funksjon. Koble til httpServer i index.ts. Start med 3 hendelsestyper: `order:new`, `order:status`, `fraud:alert`. Klienten bruker en `useWebSocket` hook som invaliderer React Query caches.

**Fase 2 (Dashboard):** Installer `@dnd-kit/core` + `@dnd-kit/sortable`. Wrap dashboard-widgets i `SortableContext`. Lagre rekkefølge + synlighet i `dashboard_settings.layout` JSON.

---

## Oppgave #40: Rollesystem

### Analyse
- Schema har allerede `role`-felt på users-tabellen
- API-validering i admin.ts har allerede enum: `["admin", "editor", "viewer"]` for opprettelse
- `requireAdmin` og `requireSuperAdmin` middleware finnes i auth.ts
- Reviewer-rolle finnes allerede via magic links
- Grunnmuren er delvis på plass — men det er ingen granulær håndheving

### Verktøy og tilnærming

| Komponent | Verktøy | Status |
|-----------|---------|--------|
| Rolledefinisjon | TypeScript enum/object | Ny kode |
| Middleware | Express middleware factory | Utvidelse av auth.ts |
| Frontend-hook | `usePermissions` React hook | Ny kode |
| Sidebar-filtrering | Filtrering av `mainNavItems` | Modifikasjon |

### Rollemodell (forslag)

| Rolle | Dashboard | Salg | Innhold | Markeds. | Analyse | System |
|-------|-----------|------|---------|----------|---------|--------|
| **Superadmin** | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| **Admin** | ✅ | ✅ | ✅ | ✅ | ✅ | Les |
| **Redaktør** | Les | — | ✅ | — | Les | — |
| **Markedsfører** | Les | Les | Les | ✅ | ✅ | — |
| **Leser** | Les | Les | Les | Les | Les | — |

### Kompleksitet: **Høy**
- Estimat: 6-8 timer
- Risiko: Høy — krever endringer i ~30 backend-ruter + sidebar + mange UI-komponenter for å skjule handlingsknapper
- Avhengigheter: Bør gjøres etter andre oppgaver for å unngå merge-konflikter

### Anbefaling
Opprett en `ROLE_PERMISSIONS` map i en felles fil. Lag `requireRole(...roles)` middleware. På frontend: `usePermissions()` hook som leser rolle fra session og returnerer `{ canEdit, canDelete, sections }`. Sidebar-filtrering er enkel — fjern items brukeren ikke har tilgang til.

---

## Oppgave #41: PDF-eksport, dokumentasjon og changelog

### Analyse
- `puppeteer` er **allerede installert** (v24) — kan generere PDF fra HTML-templates
- Toast-systemet og Radix Dialog finnes allerede for modaler
- Ingen tooltip-system finnes — må bygges

### Verktøy og muligheter

| Komponent | Alternativ 1 | Alternativ 2 | Anbefaling |
|-----------|-------------|-------------|------------|
| **PDF-generering** | `puppeteer` (allerede installert) | `pdfkit` (ny) | **Puppeteer** — allerede installert, kan gjenbruke HTML/CSS-templates |
| **Tooltips** | Radix Tooltip (allerede installert) | Egenbygd | **Radix Tooltip** — allerede i prosjektet |
| **Changelog-modal** | Radix Dialog | Drawer (vaul) | **Radix Dialog** — konsistent med resten |
| **Changelog-data** | JSON-fil | Database-tabell | **JSON-fil** — enklere å vedlikeholde manuelt |

### Kompleksitet: **Middels**
- Estimat: 6-8 timer
- Risiko: Middels — PDF-generering med Puppeteer kan være tregt i Replit-miljø. Tooltips krever mye tekst.
- Avhengigheter: Ingen

### Anbefaling
**PDF:** Opprett HTML-templates for dashboard/ordrer/kampanjer med inline CSS. Puppeteer rendrer til PDF server-side. Alternativ: Bruk `html2canvas` + `jspdf` client-side for raskere generering uten server-belastning.

**Tooltips:** Lag `admin-help.ts` med alle hjelpetekster som en flat map: `{ "dashboard": "...", "salg.ordreliste": "...", ... }`. Opprett en `HelpIcon` komponent som bruker Radix Tooltip.

**Changelog:** En `changelog.json` med poster `[{ version, date, title, items }]`. Vis i Dialog med "Hva er nytt"-knapp. Badge vises hvis `localStorage.lastSeenChangelog < latest.version`.

---

## Prioriteringsmatrise

| # | Oppgave | Kompleksitet | Verdi for bruker | Risiko | Anbefalt rekkefølge |
|---|---------|-------------|-----------------|--------|-------------------|
| #36 | Global søk (Cmd+K) | Lav | Høy | Lav | **1. Først** |
| #37 | Varslingssentral | Middels | Høy | Middels | **2.** |
| #38 | Batch + undo | Middels | Middels | Middels | **3.** |
| #41 | PDF/docs/changelog | Middels | Middels | Middels | **4.** |
| #39 | Dashboard + WebSocket | Høy | Høy | Høy | **5.** |
| #40 | Rollesystem | Høy | Middels | Høy | **6. Sist** |

### Begrunnelse
1. **Cmd+K først** — lavest risiko, høyest umiddelbar verdi, alt verktøy er installert
2. **Varslingssentral** — bygger på eksisterende orb_notifications-mønster
3. **Batch + undo** — praktisk forbedring av daglig arbeid
4. **PDF/docs/changelog** — øker profesjonalitet, verktøy er installert
5. **Dashboard + WebSocket** — mest kompleks, men høy verdi
6. **Rollesystem** — krever bredest endringer, bør gjøres til slutt for å unngå konflikter

---

## Teknisk risikovurdering

| Risikofaktor | Vurdering | Mitigering |
|-------------|-----------|------------|
| Store filer (1500+ linjer) | Merge-konflikter mellom oppgaver | Kjør oppgaver sekvensielt |
| WebSocket i Replit | Proxy-kompatibilitet | Test med Replit's WebSocket-proxy |
| Puppeteer PDF | Minne/ytelse i container | Timeout + feilhåndtering |
| Rollesystem bredde | ~30 ruter må oppdateres | Bruk generisk middleware-factory |
| React 19 kompatibilitet | Nye pakker (@dnd-kit) | Sjekk peer-deps før installering |

---

## Eksisterende verktøy som kan gjenbrukes

| Verktøy | Allerede installert | Brukes i |
|---------|-------------------|----------|
| `cmdk` | ✅ | Cmd+K dialog |
| `ws` | ✅ | WebSocket-server |
| `puppeteer` | ✅ | PDF-generering |
| `html2canvas` | ✅ | Alternativ PDF (client-side) |
| Radix Tooltip | ✅ | Hjelpetekst-tooltips |
| Radix Dialog | ✅ | Changelog-modal |
| Radix Popover | ✅ | Varslingspanel |
| Framer Motion | ✅ | Animasjoner for nye widgets |
| React Query | ✅ | Cache-invalidering via WebSocket |
| Drizzle `inArray` | ✅ | Bulk-operasjoner |

**Konklusjon:** 10 av de viktigste verktøyene er allerede installert. Kun `@dnd-kit/core` (drag-and-drop for dashboard) trenger å installeres som ny pakke.

---

*Forskningsrapport generert april 2026*
