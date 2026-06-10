# Kritisk Stabilisering og Feilretting

## What & Why
Prosjektet har flere aktive runtime-feil, TypeScript-feil som blokkerer produksjonsbygg, og sikkerhetshull som må fikses før videre utvikling. Denne oppgaven stabiliserer hele systemet for seriøs drift.

## Done looks like
- Appen bygger feilfritt (`npm run build` passerer uten TypeScript-feil)
- Ingen 500-feil på artikkeloppslag (deleted_at-kolonne eksisterer)
- Admin innholdsseksjon krasjer ikke (InnholdTab hooks fikset)
- Ingen React key-warnings i konsollen
- Alle admin-ruter krever autentisering
- Public-sider har feilhåndtering (ikke hvit skjerm ved krasj)
- Alle runtime-feil fra loggene er løst

## Out of scope
- Stor refaktorering av filstruktur (egen oppgave)
- Nye features
- Kosmetiske forbedringer

## Tasks
1. **Fiks database-migrering** — Legg til `ALTER TABLE articles ADD COLUMN IF NOT EXISTS deleted_at timestamp` i server/db.ts startup-guard. Verifiser at getArticleBySlug og alle andre artikkel-queries fungerer.

2. **Fiks TypeScript build-feil** — Installer @types/cookie og @types/cookie-signature. Fiks OpenAI SDK type guard i orb-realtime.ts (sjekk `tool.type === 'function'` før tilgang til `tool.function`). Fiks useRef initialisering i GlobalSearch.tsx. Fiks Remotion defaultProps i server/video/Root.tsx. Verifiser at `npm run build` passerer.

3. **Fiks InnholdTab Invalid Hook Call** — Identifiser og rett rotårsaken til "Invalid hook call" i InnholdTab.tsx. Sjekk for sirkulære avhengigheter, duplikat React-instanser, og feil komponent-kall. Sørg for at innholdsseksjonen i admin fungerer stabilt.

4. **Fiks React key-warnings** — Legg til key-prop på Fragment i ChannelQualityDashboard (OrdersTab.tsx). Gå gjennom andre .map()-kall uten key i admin-komponenter.

5. **Fiks sikkerhetshull** — Legg til requireAdmin middleware på /api/admin/chat/stats. Verifiser at alle /api/admin/* ruter har korrekt auth-middleware.

6. **Legg til global ErrorBoundary** — Legg til ErrorBoundary-wrapper for public-sider i App.tsx slik at brukere ikke ser hvit skjerm ved uventede feil. Vis en vennlig norsk feilmelding med "Prøv igjen"-knapp.

7. **Stabiliser edge cases og feilhåndtering** — Gå gjennom alle API-kall og sørg for robuste loading states, tom-tilstander og feilmeldinger. Fiks eventuelle console.error og warnings som gjenstår etter de andre stegene.

8. **Verifiser bygge- og deploy-prosess** — Kjør full build, verifiser at dist/index.cjs genereres korrekt, sjekk at .replit deployment config er riktig (autoscale), og at alle nødvendige env-variabler er konfigurert.

## Relevant files
- `server/db.ts`
- `server/storage.ts:585-600`
- `server/orb-realtime.ts:1-50`
- `server/websocket.ts:1-10`
- `server/video/Root.tsx`
- `client/src/components/admin/InnholdTab.tsx`
- `client/src/components/admin/OrdersTab.tsx:1126-1135`
- `client/src/components/admin/GlobalSearch.tsx:140-145`
- `client/src/App.tsx`
- `server/routes/chat.ts`
- `server/routes.ts`
- `shared/schema.ts:100-115`
- `script/build.ts`
- `.replit`
