# Backend-stabilisering og opprydding

## What & Why
Full teknisk stabilisering av backend: oppdeling av store filer, fjerne `any`-typer, standardisere feilhåndtering, og sikre robuste API-ruter. Flere server-filer er over 1000 linjer og blander ulike ansvarsområder. Feilhåndtering bruker inkonsekvent `console.error` vs `logger`, og mange ruter caster til `any` i stedet for å bruke typede interfaces.

### Kritiske filer å dele opp
- `server/anthropic.ts` (2208 linjer) — Claude-integrasjon med alt fra artikkelgenerering til innholdsanalyse
- `server/routes/reviews-pipeline.ts` (1774 linjer) — blander public/admin-ruter og verifiseringslogikk
- `server/routes/content.ts` (1612 linjer) — kategori, artikkel, bildegenerering og autokategorisering
- `server/routes/marketing.ts` (1488 linjer) — blander kampanjer, audiences, og tracking
- `server/routes/article-ai.ts` (1091 linjer) — AI-analyse og scoring
- `server/routes/admin.ts` (1073 linjer) — blander brukeradmin, system, og innholdsruter
- `server/scheduler/content-jobs.ts` (1643 linjer) — innholdspipeline scheduler
- `server/command-tools.ts` (800 linjer) — Orb AI verktøy

### Feilhåndtering å standardisere
- Erstatt `console.error` med `logger.error(tag, message, context)` overalt
- Standardiser catch-blokker: `catch (error: unknown)` i stedet for `catch (error: any)`
- Enhetlig feilrespons-format: alltid `{ error: string }` med riktig statuskode
- Fjern stille feilsluking (`catch {}`) bortsett fra der det er bevisst

### Type-sikkerhet
- Erstatt `any` med typede interfaces i ruter (driftsleder, kaptein, article-ai, marketing)
- Fjern `(req as any)` — bruk Express Request-type-extension
- Type SQL-resultater med shared interfaces i stedet for `as any[]`
- Bruk zod `safeParse` konsekvent for alle inngangsvalideringer

### Sikkerhet
- Legg til `requireAdmin` på `/api/page-content/:path` og `/api/page-content` hvis de kun er for admin-forhåndsvisning
- Slett eller ignorer `docs/matrixcore-package/modules/` som inneholder duplisert kode med brutte imports

## Done looks like
- Ingen server-filer over 800 linjer (oppdelt i logiske moduler)
- Konsekvent `logger.error/warn/info(tag, message, context)` overalt
- Null `any`-typer i catch-blokker og API-ruter
- Enhetlig feilrespons-format
- Alle admin-only-ruter har `requireAdmin`-middleware
- Appen kjører uten runtime-feil

## Out of scope
- Frontend-komponenter (dekkes av egen oppgave)
- Ny funksjonalitet
- Database-endringer

## Tasks
1. **Del opp store backend-filer** — Split anthropic.ts (artikkelgenerering, innholdsanalyse, SEO-scoring i separate filer), reviews-pipeline.ts (public/admin), content.ts (kategorier, artikler, bildejobber), marketing.ts, admin.ts, content-jobs.ts.

2. **Standardiser feilhåndtering** — Erstatt console.error med logger, type catch-blokker som unknown, enhetlig JSON-feilformat, fjern silent catches.

3. **Fjern any-typer i backend** — Type SQL-resultater, API-responser og req-objekter. Erstatt `(req as any)` med typede Express-extensions. Bruk shared interfaces for database-rader.

4. **Sikkerhetsfikser** — Legg til auth-middleware på ubeskyttede admin-ruter. Rydd i docs/matrixcore-package.

## Relevant files
- `server/anthropic.ts`
- `server/routes/reviews-pipeline.ts`
- `server/routes/content.ts`
- `server/routes/marketing.ts`
- `server/routes/article-ai.ts`
- `server/routes/admin.ts`
- `server/routes/driftsleder.ts`
- `server/routes/kaptein.ts`
- `server/scheduler/content-jobs.ts`
- `server/command-tools.ts`
- `server/routes.ts:552,593-611`
- `server/auth.ts`
