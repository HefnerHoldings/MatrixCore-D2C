# Artikkel-Hub med per-artikkel-kontroller og kvalitets-AI

## What & Why
Den eksisterende `ContentReviewPage.tsx` er en review-flate, ikke en sentral hub. Brukeren må navigere mellom 4-5 ulike skjermer for å se en artikkels fulle kontekst (innhold, bilder, SEO, kilder, lenker, ytelse, AI-historie). Samtidig kan tone, lengde og kreativ vinkling kun styres globalt via `pipeline_settings` — én planlagt artikkel kan ikke overstyres uten å påvirke alle. `critic-engine.ts` returnerer allerede strukturerte svakheter og forslag, men det finnes ingen brukervennlig måte å akseptere/avvise/automatisk fikse disse på.

Lever en helhetlig Artikkel-Hub som samler alt om én artikkel, gir per-artikkel-overstyring av tone/lengde/widgets/bilder, og presenterer kvalitetsrapport med "Fiks med AI"-knapper på hvert sjekkpunkt.

## Done looks like
- `/admin/innhold/[id]` ruter til en helhetlig Artikkel-Hub-side (ikke modal, ikke fullskjerm-overlay)
- Hub-headeren viser: tittel, status, publisert-dato, SEO-score, GEO/LLM-score, KPIer (visninger, konverteringer, inntekt, CTR), og handlingsknapper (Rediger, Re-AI, Republiser, Slett)
- Tabs i huben: Innhold · Bilder · SEO · Kilder · Lenker · Ytelse · AI-historie · Varianter
- Et fast verktøy-sidepanel som er synlig fra alle tabs, med tilgang til: AI Critic (real-time), bilde-generator, internlink-foreslag, kilde-validator, widget-bibliotek, republiser/schedule
- En planlagt artikkel kan overstyres per item: tone, lengde, antall bilder, antall internlenker, widget-set, eksterne kilder. Overstyringene lagres på `content_plan_items`-raden og brukes i stedet for `pipeline_settings`-defaults når artikkelen genereres
- Kvalitetsrapport-fanen viser strukturerte svakheter fra critic-engine som rader med score, beskrivelse, og en "Fiks med AI"-knapp som regenererer kun det aktuelle området (ikke hele artikkelen)
- "Variant"-modus genererer 2-3 versjoner av samme artikkel med litt ulike vinkler/toner; brukeren kan forhåndsvise og velge én
- ContentReviewPage forblir tilgjengelig som review-spesifikk delvisning, men brukerne ledes til den nye Hub-en som primær inngang fra Innhold-listen

## Out of scope
- Bilde-generering 2.0 (egen task — bilder-tabben viser eksisterende `image-pipeline`-output med plassholdere for fremtidig integrasjon)
- Topic clusters / pillar-spoke (egen task — Lenker-tab viser kun internlink-forslag fra dagens `internal-linker.ts`)
- Pre-generation blueprint-flyt (egen task — Hub er for eksisterende/genererte artikler)
- Kunde- eller kampanje-hubs

## Steps
1. **Schema-utvidelser for per-artikkel-overstyringer** — Utvid `content_plan_items` med felter for tone, length, image count, internal link count, widget set, and external source overrides. Sørg for at scheduler/content-pipeline leser disse foran pipeline_settings-defaults.
2. **Hub-rute og hovedlayout** — Opprett ny rute `/admin/innhold/[id]` med header (tittel, status, KPIer, handlingsknapper), tabs-rad og sidepanel-skjelett.
3. **Hub-tabs: Innhold, Bilder, SEO, Kilder, Lenker, Ytelse, AI-historie, Varianter** — Implementer hver tab. Innhold viser artikkelteksten med inline-redigering. Bilder viser featured + inline-bilder. SEO viser score + sjekkliste. Kilder lister eksterne referanser med autoritets-indikator. Lenker viser internt+eksternt nettverk. Ytelse viser visninger/konverteringer/inntekt-trend. AI-historie viser tidligere prompts og kostnader. Varianter viser/lar generere alternativ-versjoner.
4. **Verktøy-sidepanel** — Bygg det faste sidepanelet som vises på tvers av tabs med snarveier til AI Critic, bilde-generator, internlink-foreslag, kilde-validator, widget-bibliotek og republiser/schedule.
5. **Kvalitetsrapport-UI** — Bygg en strukturert rapport som tar `CriticResult`-output (scores + weaknessReport + improvementSuggestions) og presenterer som rader med "Fiks med AI"-knapper. Hver fiks-knapp kaller en målrettet endpoint som regenererer kun det relevante segmentet.
6. **Variant-modus** — Endpoint som genererer 2-3 versjoner av en artikkel med små variasjoner i tone/vinkling, og UI for å forhåndsvise og velge én som "kanonisk".
7. **Re-rut Innhold-listen** — Når brukere klikker på en artikkel fra `InnholdTab`, send dem til den nye Hub-en (ikke direkte til ContentReviewPage eller en modal).

## Relevant files
- `client/src/components/admin/ContentReviewPage.tsx`
- `client/src/components/admin/InnholdTab.tsx`
- `client/src/components/admin/InnholdSeksjon.tsx`
- `client/src/pages/admin/index.tsx`
- `server/scheduler/content-pipeline.ts`
- `server/engines/critic-engine.ts`
- `server/anthropic/article-tools.ts`
- `server/anthropic/article-complete.ts`
- `server/anthropic/article-generation.ts`
- `server/internal-linker.ts`
- `server/seo-scorer.ts`
- `shared/schema/content.ts`
- `shared/schema.ts`
