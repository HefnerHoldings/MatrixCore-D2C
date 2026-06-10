# Plattform-fundament: site-switcher og network-admin

## What & Why
I dag er admin låst til den fronten som host-headeren peker på, og det finnes ingen synlig måte å hoppe mellom Ditt Produkt, Ditt Selskap, Nova Dea, OptiSleep og kommende kunde-fronter uten å bytte URL eller logge ut og inn. For å bli en "WordPress-aktig" sentral admin må vi (1) gi alle admin-brukere en synlig site-switcher øverst til høyre i topp-baren, (2) tillate at en bruker har ulike roller på ulike fronter, og (3) gi super-admin et nettverks-perspektiv som viser alle fronter samlet.

## Done looks like
- Øverst til høyre i admin-topp-baren ligger en synlig dropdown med navnet på aktiv front og en pil — klikk åpner liste over alle fronter brukeren har tilgang til, med logo-thumbnail og primær-farge
- Dropdown har søkefelt når listen blir lang, hurtigtast (Cmd+K-variant), aktiv front markert tydelig, og en "+ Ny front"-knapp nederst
- Ved valg av annen front lastes admin på nytt med den fronten som kontekst (alle data, KPIer, sidemeny-tellere reflekterer ny front innen 1 sekund)
- Ny side "Nettverk-admin" (kun for super-admin) viser tabell over alle fronter med antall ordre/kunder/abonnementer, helse-indikator, sist innlogget admin og hurtig-bytte-knapp
- Brukere kan inviteres til en eller flere fronter, og en brukers rolle (Eier / Redaktør / Leser / Tilpasset) settes per front, ikke globalt
- Eksisterende admin-brukere får automatisk Eier-rolle på alle eksisterende fronter ved migrasjon

## Out of scope
- Ekte hvit-merket admin-domene per kunde (admin.kunde.no) — kommer i front-provisjonering-bolken
- Tenant-fakturering og ressursforbruk-måling — egen bolk
- SSO-konfigurasjon per front — egen bolk

## Steps
1. **Datamodell for per-front-tilgang** — Legg til tabell `front_users` (user_id, front_id, role, granted_at, granted_by). Backfill alle aktive admin-brukere med Eier-rolle på alle eksisterende fronter. Oppdater auth-middleware så `req.user.fronts` returnerer tilgangs-listen.
2. **Front-kontekst i sesjon** — Utvid sesjons-middleware så aktiv front-id ligger i sesjonen, ikke bare avledes fra host. Endring via API (`POST /api/admin/me/active-front`) skriver til sesjonen og invaliderer queries.
3. **Site-switcher-komponent i topp-bar** — Ny dropdown øverst til høyre i admin-shell, med logo-thumbnail per front, søk, hurtigtast, aktiv-markering, og "+ Ny front"-knapp som peker mot front-provisjonering (placeholder hvis den bolken ikke er merget enda).
4. **Backend-endepunkt for switcher** — `GET /api/admin/me/fronts` returnerer brukerens tilgangs-liste med id/slug/navn/logo/primær-farge/rolle. `POST /api/admin/me/active-front` bytter aktiv front med tilgangs-sjekk.
5. **Network-admin-side** — Ny route under MatrixCore for super-admin-rolle. Viser KPI-stripe (totale ordre/kunder/abo per front), helse-indikatorer (drift-status, åpne tvister, betalings-feil), sist innlogget admin, og hurtig-bytte-knapp per rad.
6. **Brukerinvitasjons-flyt** — Side i Innstillinger der eier kan invitere ny bruker, krysse av hvilke fronter brukeren skal ha tilgang til, og sette rolle per front. E-post-invitasjon via eksisterende sender.
7. **Tester** — Dekk: tilgangs-sjekk i API, switcher-rendering, network-admin auth-guard, rolle-overstyring per front.

## Relevant files
- `client/src/pages/admin/_shell/_shell.tsx`
- `client/src/pages/admin/_routes.ts`
- `client/src/contexts/AuthContext.tsx`
- `client/src/hooks/useAdminApi.ts`
- `server/middleware/front.ts`
- `server/middleware/auth.ts`
- `server/routes/admin-me.ts`
- `shared/schema/fronts.ts`
- `shared/schema/users.ts`
