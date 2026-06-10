# AI Kommandosentral — Unified Smart Chat

## What & Why
Oppgradere AI-chatten til en kraftig, unified kommandosentral som erstatter de tre fragmenterte chattene (AICopilotChat, KapteinChat, DriftslederChat) med én intelligent assistent som har tilgang til alle verktøy, kan utføre handlinger, gjøre nettresearch, og proaktivt foreslå tiltak basert på data og analyser.

AI-en skal være en ekspert på SEO, salg, branding og produktstrategi, kjenne Ditt Produkt-brandet intimt, og fungere som en strategisk rådgiver som forstår hele virksomheten.

## Done looks like
- Én unified chat-komponent som vises som et ekspanderbart panel i admin (erstatter KapteinChat og DriftslederChat). I ArticleStudio erstatter den AICopilotChat.
- Chat har tilgang til alle eksisterende tools: navigasjon, KPI-henting, ordrer, kampanjer, segmenter, innholdsstatus, sporings-helse, artikkelredigering, lenkeforslag, osv.
- Nytt research-verktøy: AI kan søke på nett etter studier, dokumentasjon, konkurrentanalyse, og inspirasjon — resultater vises som kilder i chatten
- AI kan snakke om og gjøre endringer på bestemte artikler (ved navn eller URL) uten å ha artikkelen åpen i editoren
- AI kan sette opp og endre automatikk i admin (publiseringsfrekvens, publiseringsdager, kategorifordeling, SEO-regler)
- Proaktiv atferd: AI presenterer oppsummering og anbefalinger ved oppstart, basert på siste data (trafikk, score-endringer, kalenderhuller)
- Brand-bevissthet: systemprompten inneholder Ditt Produkt merkevare-DNA, produktkunnskap, regelverksforståelse (EFSA), og tone of voice
- Verktøy-panel: bruker kan se hvilke verktøy AI-en har tilgjengelig, og direkte trigge dem
- Conversation memory: samtalehistorikk lagres persistent og kan refereres på tvers av økter
- Forbedret design: mørk, profesjonelt utseende som passer admin-panelet (stone-palett, ingen blå, ingen avrundede hjørner)

## Out of scope
- Erstatte backend-AI-engines (beholder Anthropic for innhold, OpenAI for tool-calling)
- Automatisk publisering uten brukerbekreftelse
- Tilgang til betalings- eller persondata utover det som allerede er tilgjengelig i admin

## Tasks
1. **Unified backend chat-endepunkt** — Nytt `POST /api/admin/ai/chat` endepunkt som samler all tool-calling logikk fra kaptein, driftsleder og copilot. Bruker OpenAI GPT-4o for tool-calling med utvidet tool-sett. Inkluderer alle eksisterende tools pluss nye: `edit_article`, `search_articles`, `update_pipeline_settings`, `get_article_scores`, `get_analytics_summary`. Kontekst-bygging henter relevant data basert på aktiv fane og samtalehistorikk.

2. **Nettresearch-verktøy** — Nytt backend-tool `web_research` som kan søke på nett etter studier, artikler, konkurrentanalyse og dokumentasjon. Integrerer med web-search capability. Resultater returneres strukturert med kilde, tittel, relevant utdrag. AI-en bruker dette til å underbygge forslag med faktisk research.

3. **Artikkelstyringsverktøy** — Nye tools: `search_articles` (søk på tittel/slug/nøkkelord), `get_article_detail` (hent full artikkel med scores), `edit_article_content` (gjør AI-endringer i en navngitt artikkel med automatisk versjonering), `batch_article_action` (utfør handling på flere artikler). AI-en kan jobbe med artikler uten at de er åpne i editoren.

4. **Admin-automasjonsverktøy** — Nye tools: `update_pipeline_settings` (endre publiseringsfrekvens, dager, genererings-tid), `get_pipeline_settings` (les gjeldende innstillinger), `create_content_plan_item` (legg til i innholdskalenderen), `trigger_pipeline_action` (start spesifikke pipeline-jobber som rank-tracking, score-beregning). Lar AI-en sette opp og styre automatikk.

5. **Proaktiv AI-intelligens** — Ved chat-oppstart: AI henter en kompakt oppsummering (siste 7d KPIer, kalenderhuller, artikler med fallende trafikk, score-forbedringskandidater) og presenterer prioriterte anbefalinger. Bruker et "morning brief"-mønster der AI-en starter med: "Her er det jeg ser akkurat nå..." fulgt av konkrete tiltak.

6. **Brand-bevissthet og systemprompt** — Utvidet systemprompt som inneholder Ditt Produkt merkevare-DNA (luksuriøs, vitenskapelig, norsk), produktkunnskap (betakaroten, astaxantin, ingredienser), regulatorisk forståelse (EFSA-regler for kosttilskudd), tone of voice guidelines, og SEO/salgs-ekspertise. AI-en skal svare som en erfaren merkevare- og digital strateg.

7. **Unified frontend chat-komponent** — Ny `CommandChat` komponent som erstatter KapteinChat, DriftslederChat og AICopilotChat. Designet med stone-palett, flat design, uten avrundede hjørner. Inkluderer: verktøy-indikator (viser når AI bruker et tool), research-resultater med kilde-kort, artikkelforslag med ett-klikks-aksept, action-confirmation cards, og conversation-historikk med økt-velger.

## Relevant files
- `client/src/components/AICopilotChat.tsx`
- `client/src/components/admin/KapteinChat.tsx`
- `client/src/components/admin/DriftslederChat.tsx`
- `server/routes/kaptein.ts`
- `server/routes/driftsleder.ts`
- `server/kaptein-tools.ts`
- `server/kaptein-context.ts`
- `server/kaptein-proactive.ts`
- `server/routes/content.ts`
- `server/anthropic.ts`
- `client/src/pages/admin/index.tsx`
- `client/src/pages/admin/ArticleStudio.tsx`
