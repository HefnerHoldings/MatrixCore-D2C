# AI Resilience: Feilhåndtering, varsler og fallback

## What & Why
Alle AI-funksjoner (artikkelgenerering, bulkplan, SEO-audit, keyword research, annonsetekst, markedsstrategi, m.m.) bruker Anthropic API direkte uten robust feilhåndtering. Når kreditter er tomme eller tjenesten er nede, får admin kryptiske feilmeldinger uten varsler i dashboardet. OpenAI (GPT-4o) er allerede i bruk for bilde-oppgaver og kan fungere som fallback for tekstgenerering.

## Done looks like
- Alle AI-kall har tydelige norske feilmeldinger ved kredittstopp, rate-limit eller nedetid
- Admin-dashboardet viser en sanntidsvarsel (gullbjelle) når AI-tjenesten feiler, med link til relevant seksjon
- Når Anthropic er utilgjengelig, faller systemet automatisk tilbake til OpenAI GPT-4o for tekstgenerering
- Admin kan se hvilken AI-provider som er aktiv

## Out of scope
- Admin-UI for å manuelt velge provider (kan komme senere)
- Bytte provider for Orb/sanntidschat (bruker allerede OpenAI separat)
- Bytte provider for bildegenerering (bruker allerede OpenAI)

## Tasks
1. **Sentral AI-feilhåndterer** — Lag en `safeAnthropicCall()` wrapper i klientfilen som fanger kredittstopp, rate-limit og nedetid. Ved kredittstopp opprettes admin-varsel (kun én gang per restart).

2. **Nye varseltyper** — Legg til `ai_credit_exhausted` og `ai_service_error` i varselsystemet, med riktige ikoner og farger i bjellemenyen, markert som kritisk for sanntidslevering via WebSocket.

3. **Oppdater alle Anthropic-kallsteder** — Gå gjennom alle 16+ filer som kaller Anthropic API og sikre feilhåndtering med norske meldinger. Fjern rå API-feil fra brukervendte responser.

4. **OpenAI fallback-system** — Lag en `callAI()` funksjon som prøver Anthropic først, og ved kredittstopp/vedvarende feil automatisk bytter til OpenAI GPT-4o. Konverterer meldingsformat mellom providers.

5. **Dashboard-indikator** — Legg til en liten statusindikator (f.eks. i sidebar eller system-panel) som viser aktiv AI-provider.

## Relevant files
- `server/anthropic/client.ts`
- `server/anthropic/article-generation.ts`
- `server/anthropic/article-complete.ts`
- `server/anthropic/article-tools.ts`
- `server/anthropic/ad-generation.ts`
- `server/notifications.ts`
- `client/src/components/admin/NotificationBell.tsx`
- `server/routes/content-plans.ts:669-680`
- `server/routes/content-articles.ts`
- `server/routes/article-optimize.ts`
- `server/routes/article-audit.ts`
- `server/routes/content-analytics.ts`
- `server/routes/reports.ts`
- `server/routes/chat.ts`
- `server/image-pipeline.ts`
- `server/keyword-research.ts`
- `server/marketing-strategist.ts`
- `server/services/intelligence-service.ts`
- `server/engines/model-router.ts`
