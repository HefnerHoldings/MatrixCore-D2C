# Sporings-snippets — full CRUD og live-injeksjon

## Mål
`SporingsSnippets.tsx` viser i dag en hardkodet liste over "planlagte snippets" (Meta-pixel, GA4, GTM osv) sammen med ekte marketing-koblinger. Det finnes ingen tabell, ingen CRUD og ingen mekanisme for å faktisk injisere snippets på frontend.

## Scope

### Datamodell
Ny tabell `snippet_definitions` i `shared/schema/admin-modules.ts`:
- `id` (uuid)
- `front_id` (text, scoping per merkevare/front — nullable for global)
- `name` (text)
- `provider` (text — `meta`, `ga4`, `gtm`, `tiktok`, `linkedin`, `custom`)
- `location` (enum: `head_start`, `head_end`, `body_start`, `body_end`)
- `payload` (text — selve script-koden eller pixel-id)
- `is_active` (boolean)
- `created_at`, `updated_at`

Insert/select Zod-schemas via `drizzle-zod`.

### Backend
- `GET /api/admin/snippets?frontId=...` — liste.
- `POST /api/admin/snippets` — opprett.
- `PATCH /api/admin/snippets/:id` — oppdater (inkl. is_active toggle).
- `DELETE /api/admin/snippets/:id`.
- `GET /api/snippets/active?host=...` — public endpoint som frontend bruker for live-injeksjon (returnerer kun aktive, scoped per host/front).

### UI (`SporingsSnippets.tsx`)
1. Erstatt `planlagteSnippets`-konstanten med `useQuery` mot `/api/admin/snippets`.
2. KPI-kort hentes fra ekte data:
   - "Snippets registrert" = total count
   - "Aktive" = count med is_active=true
   - "Hendelser" og "Feil" markeres som "ikke aktivert ennå" til tracking-mottak finnes (egen task).
3. Tabell: navn, provider-ikon, lokasjon, aktiv-toggle (live update), redigert-tid.
4. "Ny snippet"-knapp → drawer med felter (navn, provider-dropdown, lokasjon-dropdown, payload-textarea med syntax-hint, aktiv-toggle).
5. Rediger-knapp åpner samme drawer i edit-modus.
6. Slett-knapp med bekreftelse.

### Live-injeksjon
- I `client/index.html` (eller en root-komponent) hent `/api/snippets/active?host=window.location.host` ved sidelast.
- Injiser hver payload i riktig lokasjon med `dangerouslySetInnerHTML` (kun for trusted admin-laget innhold).
- Cache 5 minutter på server-siden.

## Akseptanse
- Opprett en GA4-snippet → den vises i listen og kan aktiveres.
- Aktiv snippet leveres via `/api/snippets/active` og injiseres på frontend.
- Deaktivere → fjernet fra public endpoint innen 5 minutter.

## Filer som berøres
- `shared/schema/admin-modules.ts`
- `server/routes/admin-modules.ts`
- `server/routes/public.ts` (eller ny `server/routes/snippets-public.ts`)
- `client/src/pages/admin/_shell/SporingsSnippets.tsx`
- `client/src/hooks/useAdminApi.ts`
- `client/index.html` eller `client/src/main.tsx`
