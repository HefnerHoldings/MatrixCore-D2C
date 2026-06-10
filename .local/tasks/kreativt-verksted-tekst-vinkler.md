# Kreativt Verksted — Tekst og Vinkler

## What & Why
Bygge AI-drevne tekst- og vinklingsfunksjoner for Kreativt Verksted. Claude (Anthropic) brukes direkte via API-nøkkel for all strategisk og tekstlig innholdsproduksjon. Systemet skal generere vinkler (hooks), annonsetekst per plattform med riktige tegngrenser, og inkludere historisk ytelsesdata som kontekst for AI-en.

## Done looks like
- Brief-endepunkt som tar kampanjemål, målgruppe, budskap, plattformer, tone og antall varianter (1-4) — lagrer som creative_project
- AI-vinklingsgenerator som lager 3-7 strategiske vinkler (vitenskapelig, sosial bevis, problem-løsning, livsstil, UGC osv) med hook, målgruppe-match og plattformanbefaling per vinkel
- Tekstgenerator per plattform med nøyaktige tegngrenser:
  - Meta Feed: headline (40), primary text (125), description (30)
  - Meta Stories/Reels: headline overlay, CTA-tekst
  - VG Native: headline (50), brødtekst (90)
  - Google Display: headline 1 (30), headline 2 (30), description (90)
  - Snapchat: headline (34), body (45)
  - TikTok: hook-script (5s), overlay-tekst (50), CTA
- Tekstvarianter genereres per valgt vinkling (1-4 varianter, én per vinkling)
- Claude får kontekst fra AI Knowledge Base med historisk ROAS, CPA og ytelsesinnsikt
- Alle tekster lagres som creative_assets med type="text" knyttet til prosjektet

## Out of scope
- Frontend-UI (egen oppgave)
- Bildegenerering (oppgave 1)
- Videogenerering (egen oppgave)

## Tasks
1. **Brief-endepunkt** — POST `/api/admin/studio/brief` som oppretter et creative_project med brief-data (kampanjenavn, målgruppe, budskap, plattformer, medietype, antall varianter, tone). Returnerer prosjekt-ID.

2. **Vinklingsgenerator** — POST `/api/admin/studio/generate-angles` som kaller Claude direkte via Anthropic SDK med produktkontekst, brief-data og historisk ytelsesdata. Returnerer 3-7 vinkler med hook, beskrivelse, plattformanbefaling og emotional trigger. Lagrer valgte vinkler i prosjektet.

3. **Plattform-tekstgenerator** — POST `/api/admin/studio/generate-copy` som for hver valgt vinkling genererer tekst tilpasset alle valgte plattformer. Claude får eksakte tegngrenser og plattformspesifikke krav som system-prompt. Returnerer strukturert objekt med tekst per plattform per variant.

4. **Knowledge Base-integrasjon** — Gjenbruk eksisterende `getKnowledgeBaseContext()` fra ads-rutene for å gi Claude historisk ytelsesdata (top-performing headlines, CPA, ROAS per plattform) som kontekst under generering.

## Relevant files
- `server/anthropic.ts`
- `server/routes/ads.ts`
- `shared/schema.ts:1784-1890`
