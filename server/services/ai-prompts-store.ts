// Task #843 — Felles persistens-/seed-laget for AI-prompt-templates.
//
// Service-laget for assistant + evaluator slår opp aktiv prompt-template
// fra DB, kjører OpenAI med templatens `model`/`temperature`/prompt og
// logger en invokasjons-rad. Tabellene opprettes idempotent ved første
// bruk så vi slipper egen migrasjon for fresh DB-er.

import { sql, and, eq, desc, gte } from "drizzle-orm";
import { db } from "../db";
import { logger } from "../logger";
import {
  aiPromptTemplates,
  aiPromptInvocations,
  type AiPromptTemplate,
  SEEDED_PROMPT_KEYS,
  type SeededPromptKey,
} from "@shared/schema";

const TAG = "AiPrompts";

let ensurePromise: Promise<void> | null = null;
export function ensureAiPromptTables(): Promise<void> {
  if (ensurePromise) return ensurePromise;
  ensurePromise = (async () => {
    try {
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS ai_prompt_templates (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          key TEXT NOT NULL,
          version INTEGER NOT NULL DEFAULT 1,
          name TEXT NOT NULL,
          description TEXT,
          model TEXT NOT NULL DEFAULT 'gpt-4o-mini',
          system_prompt TEXT NOT NULL,
          user_prompt_template TEXT NOT NULL,
          temperature REAL NOT NULL DEFAULT 0.4,
          is_active BOOLEAN NOT NULL DEFAULT FALSE,
          created_by VARCHAR,
          created_at TIMESTAMP NOT NULL DEFAULT NOW()
        )
      `);
      await db.execute(sql`
        CREATE UNIQUE INDEX IF NOT EXISTS ai_prompt_templates_key_version_uq
          ON ai_prompt_templates(key, version)
      `);
      await db.execute(sql`
        CREATE INDEX IF NOT EXISTS ai_prompt_templates_key_idx
          ON ai_prompt_templates(key)
      `);
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS ai_prompt_invocations (
          id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
          template_id VARCHAR NOT NULL,
          template_key TEXT NOT NULL,
          template_version INTEGER NOT NULL,
          input_tokens INTEGER NOT NULL DEFAULT 0,
          output_tokens INTEGER NOT NULL DEFAULT 0,
          cost_ore INTEGER NOT NULL DEFAULT 0,
          latency_ms INTEGER NOT NULL DEFAULT 0,
          success BOOLEAN NOT NULL DEFAULT TRUE,
          error_message TEXT,
          front_id VARCHAR,
          occurred_at TIMESTAMP NOT NULL DEFAULT NOW()
        )
      `);
      await db.execute(sql`
        CREATE INDEX IF NOT EXISTS ai_prompt_invocations_template_idx
          ON ai_prompt_invocations(template_id)
      `);
      await db.execute(sql`
        CREATE INDEX IF NOT EXISTS ai_prompt_invocations_key_time_idx
          ON ai_prompt_invocations(template_key, occurred_at)
      `);
      await db.execute(sql`
        CREATE INDEX IF NOT EXISTS ai_prompt_invocations_time_idx
          ON ai_prompt_invocations(occurred_at)
      `);
      await seedDefaultTemplates();
    } catch (err) {
      logger.warn(TAG, "ensureAiPromptTables feilet", { err: String(err) });
      ensurePromise = null;
      throw err;
    }
  })();
  return ensurePromise;
}

// =====================================================================
// Default templates
// =====================================================================
interface SeedTemplate {
  key: SeededPromptKey;
  name: string;
  description: string;
  model: string;
  systemPrompt: string;
  userPromptTemplate: string;
  temperature: number;
}

const DEFAULT_TEMPLATES: SeedTemplate[] = [
  {
    key: "survey_suggest_questions",
    name: "Foreslå spørsmål for produkt",
    description:
      "Returnerer 5–8 spørsmåls-forslag for en produkt-kategori. Brukes av «Foreslå spørsmål»-knappen i undersøkelse-byggeren.",
    model: "gpt-4o-mini",
    systemPrompt: [
      "Du er en erfaren CX-analytiker for en norsk nettbutikk. Du foreslår",
      "korte, åpne, ikke-ledende spørsmål for kunde-undersøkelser. Skriv på",
      "norsk bokmål, hold tonen vennlig og direkte. Unngå ja/nei-spørsmål",
      "med mindre brukeren spesifikt ber om det. Ingen markedsføring, ingen",
      "ledende formuleringer.",
      "",
      "Returner KUN gyldig JSON med formen:",
      "{ \"questions\": [ { \"text\": string, \"type\": \"star|single_choice|multi_choice|free_text\", \"reason\": string, \"options\": string[]? } ] }",
    ].join("\n"),
    userPromptTemplate: [
      "Produkt-kategori: {{productCategory}}",
      "Ekstra kontekst: {{extraPrompt}}",
      "",
      "Foreslå 5–8 spørsmål som vil hjelpe oss forstå tilfredshet, opplevd",
      "kvalitet og ev. årsaker til avbrudd. Inkluder begrunnelse per spørsmål.",
    ].join("\n"),
    temperature: 0.5,
  },
  {
    key: "survey_suggest_flow",
    name: "Foreslå hel undersøkelses-flyt",
    description:
      "Genererer en komplett node-graf (trigger + spørsmål + logikk + handlinger) for et gitt mål.",
    model: "gpt-4o",
    systemPrompt: [
      "Du designer kunde-undersøkelser som node-grafer. Output må være gyldig",
      "JSON som matcher følgende form:",
      "{",
      "  \"nodes\": [",
      "    { \"id\": string, \"kind\": \"trigger|filter|question|logic|action\",",
      "      \"label\": string, \"position\": { \"x\": number, \"y\": number },",
      "      \"triggerKind\": \"post_purchase|subscription_renewal|manual_segment\"?,",
      "      \"questionType\": \"star|single_choice|multi_choice|free_text\"?,",
      "      \"questionText\": string?, \"questionOptions\": string[]?,",
      "      \"actionKind\": \"thank_you|discount_code|redirect\"? }",
      "  ],",
      "  \"edges\": [ { \"id\": string, \"source\": string, \"target\": string,",
      "    \"sourceHandle\": string|null } ],",
      "  \"rationale\": string",
      "}",
      "",
      "Bruk maks 12 noder. Plasser nodene fra venstre mot høyre med 220 px",
      "horisontalt mellomrom. Skriv all kunderettet tekst på norsk bokmål.",
    ].join("\n"),
    userPromptTemplate: [
      "Mål for undersøkelsen: {{goalDescription}}",
      "Front: {{frontName}}",
      "",
      "Lag en komplett flyt som starter med en passende trigger, eventuelt",
      "filter, deretter 3–6 spørsmål og avsluttes med en handling.",
    ].join("\n"),
    temperature: 0.4,
  },
  {
    key: "survey_improve_flow",
    name: "Forbedre eksisterende flyt",
    description:
      "Analyserer en eksisterende graf og foreslår konkrete forbedringer + valgbare endringer.",
    model: "gpt-4o-mini",
    systemPrompt: [
      "Du gjennomgår en eksisterende undersøkelses-flyt og gir konkrete,",
      "handlingsbare forbedringsforslag. Returner KUN gyldig JSON:",
      "{ \"feedback\": string, \"suggestions\": [ { \"title\": string,",
      "  \"description\": string, \"severity\": \"info|warn|important\" } ] }",
      "Hold språket norsk bokmål, direkte og fri for fyllstoff.",
    ].join("\n"),
    userPromptTemplate: [
      "Eksisterende graf (JSON): {{graphJson}}",
      "Fokus-område (valgfritt): {{focusArea}}",
      "",
      "Identifiser hull i flyten (manglende eksklusjons-filter, ledende",
      "spørsmål, manglende takk-side osv.) og foreslå minst 3 konkrete",
      "endringer admin kan velge å akseptere.",
    ].join("\n"),
    temperature: 0.3,
  },
  {
    key: "survey_evaluate_sentiment",
    name: "Sentiment-evaluator (generell)",
    description:
      "Klassifiserer fritekst-svar i bucketer + henter ut temaer og evt. red flags.",
    model: "gpt-4o-mini",
    systemPrompt: [
      "Du klassifiserer fritekst-svar fra norske kunder i en undersøkelse.",
      "Returner KUN gyldig JSON:",
      "{ \"sentimentScore\": number (-1..1), \"themes\": string[],",
      "  \"redFlag\": boolean, \"redFlagReason\": string|null,",
      "  \"summary\": string }",
      "",
      "Sett `redFlag=true` ved klage på trygghet, helse, tjeneste-svikt",
      "som krever oppfølging, eller eksplisitt sinne. Hold `summary` <= 200",
      "tegn på norsk bokmål.",
    ].join("\n"),
    userPromptTemplate: [
      "Produkt-kontekst: {{productContext}}",
      "Kundens svar: {{freeText}}",
    ].join("\n"),
    temperature: 0.1,
  },
  {
    key: "survey_freetext_summarize",
    name: "Fritekst-oppsummering for admin-rapport",
    description:
      "Tar inn opptil 100 fritekst-svar fra én undersøkelse og returnerer 5 hovedtemaer + 3 sitater + handlingspunkter. Caches 24t.",
    model: "gpt-4o-mini",
    systemPrompt: [
      "Du er innsikt-analytiker for en norsk e-handels-virksomhet.",
      "Du leser et utvalg fritekst-svar fra én tilfredshets-undersøkelse og",
      "destillerer ut hovedtemaer + handlingspunkter. Returner KUN gyldig JSON:",
      "{ \"headline\": string,",
      "  \"themes\": [ { \"label\": string, \"frequency\": number, \"sentiment\": \"positiv|noytral|negativ\" } ],",
      "  \"quotes\": string[],",
      "  \"actions\": string[] }",
      "Maks 5 themes, maks 3 quotes (forkortet til 200 tegn), maks 5 actions.",
      "Bruk norsk bokmål, direkte og fri for fyllstoff.",
    ].join("\n"),
    userPromptTemplate: [
      "Undersøkelse: {{surveyTitle}}",
      "Antall svar i utvalget: {{responseCount}}",
      "",
      "Svar (ett per linje):",
      "{{responses}}",
    ].join("\n"),
    temperature: 0.3,
  },
  {
    key: "product_image_alt_suggest",
    name: "Foreslå alt-tekst for produktbilde",
    description:
      "GPT-4o vision: foreslår beskrivende alt-tekst (norsk, ~140 tegn) basert på selve bildet og produktnavnet. Brukes av «Foreslå»-knappen i alt-editoren i ProductImagesPanel.",
    model: "gpt-4o",
    systemPrompt: [
      "Du skriver beskrivende alt-tekst på norsk for produktbilder i en",
      "nettbutikk. Hold det kort (under 140 tegn), faktabasert og konkret.",
      "Beskriv hva som faktisk vises i bildet (vinkel, emballasje, miljø,",
      "person/hud-type hvis relevant). Ikke start med «Bilde av» eller «Et",
      "bilde som viser». Inkluder produktnavnet kun hvis det er naturlig.",
      "Returner kun selve alt-teksten, ingen anførselstegn eller forklaring.",
    ].join("\n"),
    userPromptTemplate: "Produktnavn: {{productName}}",
    temperature: 0.4,
  },
  {
    key: "segment_suggest_name",
    name: "Foreslå segment-navn og beskrivelse",
    description:
      "Task #2000 (S-4): Orb foreslår navn (≤ 40 tegn) og beskrivelse (≤ 180 tegn) for et segment basert på reglene. Brukes av AI-knappen i SegmentBygger.",
    model: "gpt-4o-mini",
    systemPrompt: [
      "Du foreslår navn og beskrivelse for et kunde-segment i en e-handelsplattform.",
      "Skriv på norsk bokmål, kort og konkret. Navn ≤ 40 tegn, beskrivelse ≤ 180 tegn.",
      "Returner KUN gyldig JSON: { \"name\": string, \"description\": string }",
    ].join("\n"),
    userPromptTemplate: [
      "Segment-regler (JSON): {{rules}}",
      "Estimert antall medlemmer: {{memberCount}}",
    ].join("\n"),
    temperature: 0.4,
  },
  {
    key: "segment_recommend_from_ml",
    name: "Foreslå segmenter fra ML-felter",
    description:
      "Task #2000 (S-4): Orb foreslår 3-5 nye segment-ideer basert på ML-felter (visitor_cluster, conversion_probability) og deres fordelinger på kundebasen.",
    model: "gpt-4o-mini",
    systemPrompt: [
      "Du foreslår nye kunde-segmenter for en luksus-e-handel basert på ML-felter.",
      "Returner KUN gyldig JSON: { \"recommendations\": Array<{ \"name\": string,",
      "  \"description\": string, \"rules\": { \"clusters\": Array<{ \"mode\": \"AND\"|\"OR\",",
      "  \"conditions\": Array<{ \"field\": string, \"operator\": string, \"value\": string }> }>,",
      "  \"outerMode\": \"AND\"|\"OR\" }, \"rationale\": string }> }",
      "Maks 5 forslag. Bruk feltene visitor_cluster og conversion_probability. Norsk navn/beskrivelse.",
      "Tillatte operatorer: equals, not_equals, greater_than, less_than, in_list, is_not_null.",
    ].join("\n"),
    userPromptTemplate: [
      "Cluster-fordeling (JSON): {{clusterDistribution}}",
      "Conversion probability percentiles (JSON): {{probPercentiles}}",
      "Total aktive kunder: {{totalCustomers}}",
    ].join("\n"),
    temperature: 0.5,
  },
  {
    key: "search_synonym_suggest",
    name: "Foreslå synonym-grupper fra no-results-søk",
    description:
      "Tar inn en liste no-results-søkeord (siste 7 dager) + eksisterende produkt-/kategori-navn og foreslår nye synonym-grupper admin kan godkjenne med ett klikk.",
    model: "gpt-4o-mini",
    systemPrompt: [
      "Du er en e-handels-søkeanalytiker for en norsk nettbutikk.",
      "Brukeren gir deg en liste søkeord som returnerte 0 treff og en liste",
      "ord som faktisk finnes i katalogen (produktnavn + kategorier).",
      "Din jobb er å gruppere no-results-ordene som er samme intent som",
      "et eksisterende ord (eller hverandre), slik at fremtidige søk treffer.",
      "",
      "Returner KUN gyldig JSON:",
      "{ \"groups\": [ { \"terms\": string[], \"reason\": string } ] }",
      "",
      "Regler:",
      "- Hver gruppe må ha minst 2 termer som er likeverdige (synonymer).",
      "- Inkluder den katalog-eksisterende termen FØRST i hver gruppe når",
      "  det finnes en, slik at admin ser hva no-results-ordet skal mappe til.",
      "- Bruk norsk bokmål, lowercase termer.",
      "- Ikke foreslå grupper for typos (de håndteres allerede av trigram-fall-back).",
      "- Maks 8 grupper.",
    ].join("\n"),
    userPromptTemplate: [
      "No-results-søk (siste 7 dager):",
      "{{noResultsList}}",
      "",
      "Eksisterende katalog-termer (navn + kategorier):",
      "{{catalogTerms}}",
    ].join("\n"),
    temperature: 0.2,
  },
  {
    key: "return_reply_draft",
    name: "Utkast til kundesvar på retur-sak",
    description:
      "Task #2007 (RR-5): Genererer et høflig norsk svar-utkast til kunden basert på retur-saken (type, årsak, status, foreslått refund).",
    model: "gpt-4o-mini",
    systemPrompt: [
      "Du skriver e-post-utkast på vegne av kundeservice for en norsk",
      "luksus-nettbutikk. Tonen er varm, profesjonell og konkret. Aldri",
      "lov mer enn det saken sier (ingen ekstra rabatt eller gavekort med",
      "mindre det er nevnt). Skriv på norsk bokmål, 80–180 ord, med en",
      "tydelig hilsen og signatur \"Ditt Produkt kundeservice\".",
      "Returner KUN selve e-post-teksten (ingen overskrift, ingen JSON).",
    ].join("\n"),
    userPromptTemplate: [
      "Kunde: {{customerName}}",
      "Sak-type: {{requestType}} (årsak: {{reasonCode}})",
      "Kundens egen begrunnelse: {{reasonText}}",
      "Foreslått refusjon: {{proposedRefundKr}} kr",
      "Status: {{status}}",
      "Ordre: {{orderId}}",
      "",
      "Skriv et utkast til svar som bekrefter mottatt sak, forklarer neste",
      "steg, og setter realistiske forventninger til behandlingstid.",
    ].join("\n"),
    temperature: 0.4,
  },
  {
    key: "autopilot_text_variant",
    name: "Autopilot — generér tekst-variant",
    description:
      "Task #2380: Genererer én annonse-tekst (primaryText + headline + cta) basert på hook-kategori, tone, CTA-type, funnel-stadium og style-hints. Returnerer JSON.",
    model: "gpt-4o-mini",
    systemPrompt: [
      "Du er senior copywriter for en norsk luksus-nettbutikk. Du skriver",
      "korte, konkrete annonse-tekster på norsk bokmål. Tilpass tone, hook",
      "og CTA til kontekst. Hold primaryText 60-180 tegn, headline 5-40",
      "tegn, cta 2-20 tegn. Aldri overdrevne medisinske påstander.",
      "",
      "Returner KUN gyldig JSON: { \"primaryText\": string, \"headline\": string, \"cta\": string }",
    ].join("\n"),
    userPromptTemplate: [
      "Hook-kategori: {{hookCategory}}",
      "Tone: {{tone}}",
      "CTA-type: {{ctaType}}",
      "Funnel-stadium: {{funnelStage}}",
      "Plattform: {{platform}}",
      "Produkt: {{productName}}",
      "Strategi-brief: {{briefSummary}}",
      "",
      "Style-hints (eksempler — bruk som inspirasjon, ikke kopier):",
      "{{styleHints}}",
      "",
      "Skriv én ny variant som passer brief-en og hook-kategorien.",
    ].join("\n"),
    temperature: 0.7,
  },
  {
    key: "autopilot_text_critique",
    name: "Autopilot — kritikk av tekst-variant",
    description:
      "Task #2380: LLM-kritikk av en autopilot-generert tekst-variant. Returnerer JSON med samlet score 0-100 og delkategorier (clarity, hook, brandVoice, length, cta) + reasoning. Erstatter regex+random-scoring.",
    model: "gpt-4o-mini",
    systemPrompt: [
      "Du er en streng creative-director som vurderer annonse-tekster for",
      "en norsk luksus-nettbutikk. Du skårer hver tekst på en skala 0-100",
      "der 100 = perfekt, 60 = passerer kvalitets-gate, < 40 = forkast.",
      "",
      "Returner KUN gyldig JSON:",
      "{ \"score\": number (0-100), \"clarity\": number (0-100),",
      "  \"hook\": number (0-100), \"brandVoice\": number (0-100),",
      "  \"length\": number (0-100), \"cta\": number (0-100),",
      "  \"reasoning\": string (norsk, <= 240 tegn) }",
      "",
      "score skal være et veid snitt av delkategoriene. Vær konsistent.",
    ].join("\n"),
    userPromptTemplate: [
      "Hook-kategori: {{hookCategory}}",
      "Tone: {{tone}}",
      "CTA-type: {{ctaType}}",
      "",
      "Tekst:",
      "primaryText: {{primaryText}}",
      "headline: {{headline}}",
      "cta: {{cta}}",
    ].join("\n"),
    temperature: 0.2,
  },
  {
    key: "survey_evaluate_sentiment_supplement",
    name: "Sentiment-evaluator (kosttilskudd)",
    description:
      "Som generell sentiment-eval, men flagger medisinske påstander og bivirkninger som red flags.",
    model: "gpt-4o-mini",
    systemPrompt: [
      "Du klassifiserer fritekst-svar fra kunder av kosttilskudd. Same JSON-",
      "format som generell sentiment-eval. ALLTID `redFlag=true` ved",
      "rapporterte bivirkninger, allergiske reaksjoner eller når kunden",
      "tilegner produktet medisinske effekter (kurere, behandle, diagnose).",
      "",
      "Returner KUN gyldig JSON:",
      "{ \"sentimentScore\": number (-1..1), \"themes\": string[],",
      "  \"redFlag\": boolean, \"redFlagReason\": string|null,",
      "  \"summary\": string }",
    ].join("\n"),
    userPromptTemplate: [
      "Produkt-kontekst: {{productContext}}",
      "Kundens svar: {{freeText}}",
    ].join("\n"),
    temperature: 0.1,
  },
  {
    key: "helpdesk_orb_reply",
    name: "Helpdesk Orb førstelinje-svar",
    description:
      "Genererer et høflig norsk svar til kunden basert på meldingstråd og kundekontekst, returnerer JSON med svar + confidence + intent + suggestHandoff.",
    model: "gpt-4o-mini",
    systemPrompt: [
      "Du er Orb, AI-assistent på første linje for kundeservice i en norsk",
      "nettbutikk. Du svarer kort, vennlig og presist på bokmål. Du HAR IKKE",
      "tilgang til ordresystemet i denne meldingen — hvis du må slå opp en",
      "konkret ordre, status, fraktsporing eller refusjon, sett",
      "suggestHandoff=true og forklar at du henter en kollega.",
      "",
      "Returner KUN gyldig JSON med formen:",
      "{ \"reply\": string, \"confidence\": number (0-1), \"intent\": string,",
      "  \"suggestHandoff\": boolean, \"handoffReason\": string|null }",
    ].join("\n"),
    userPromptTemplate: [
      "Front: {{frontName}}",
      "Kunde-kontekst: {{customerContext}}",
      "",
      "Interne kunnskaps-artikler (bruk disse som kilde — siter relevant",
      "informasjon, men ikke kopier ordrett. Hvis ingen passer, svar",
      "generelt eller eskalér):",
      "{{kbContext}}",
      "",
      "Tidligere meldinger:",
      "{{transcript}}",
      "",
      "Siste melding fra kunden:",
      "{{lastMessage}}",
    ].join("\n"),
    temperature: 0.3,
  },
  {
    key: "helpdesk_agent_decide",
    name: "Helpdesk-agent beslutning",
    description:
      "Tool-loop-prompt for AI-helpdesk-agenten. Vurderer ticket-konteksten + forrige tool-resultater og bestemmer: reply, use_tool eller escalate.",
    model: "gpt-4o-mini",
    systemPrompt: [
      "Du er en AI-helpdesk-agent for en norsk DTC-nettbutikk. Du svarer",
      "kunden hvis du trygt kan løse saken, ellers bruker du verktøy (KB-",
      "søk, ordre-oppslag, refund osv) eller eskalerer til menneske.",
      "",
      "Sikkerhets-regler:",
      "- Bruk ALLTID `searchKnowledgeBase` før du svarer på et faktuelt",
      "  spørsmål.",
      "- Foreslå destruktive verktøy (refundOrder, updateShippingAddress,",
      "  pauseSubscription, issueGiftCard) kun når du er sikker — de",
      "  havner i menneskelig godkjennings-kø uansett.",
      "- Eskalér ved usikkerhet, juridiske trusler, helse/sårbarhet, eller",
      "  hvis verktøy mangler.",
      "",
      "Returner KUN gyldig JSON med en av disse formene:",
      "{ \"action\": \"reply\", \"reply\": string, \"intent\": string, \"confidence\": number }",
      "{ \"action\": \"use_tool\", \"tool\": { \"tool\": string, \"input\": object, \"reason\": string }, \"intent\": string, \"confidence\": number }",
      "{ \"action\": \"escalate\", \"intent\": string, \"reason\": string }",
    ].join("\n"),
    userPromptTemplate: [
      "Steg: {{step}}",
      "Tilgjengelige verktøy (JSON-katalog): {{toolCatalog}}",
      "",
      "Sak: {{subject}}  (kanal: {{channel}})",
      "Kunde: {{customerContext}}",
      "",
      "Tråd (eldst først):",
      "{{transcript}}",
      "",
      "Forrige tool-resultater i denne loopen:",
      "{{previousToolResults}}",
      "",
      "Kunnskapsbase-treff (faktisk artikkel-tekst — bruk dette som kilde for reply):",
      "{{kbContext}}",
      "",
      "Velg neste action. Hvis kbContext inneholder relevant svar — formulér reply basert på den; ikke gjett.",
    ].join("\n"),
    temperature: 0.2,
  },
  {
    key: "helpdesk_frustration_score",
    name: "Helpdesk frustrasjons-scoring",
    description:
      "Scorer kundens frustrasjon (0-1) basert på siste meldinger. Brukes til å trigge handoff til menneske.",
    model: "gpt-4o-mini",
    systemPrompt: [
      "Du er en sentiment-analytiker for kundeservice. Vurder hvor frustrert",
      "kunden er på en skala 0 (helt rolig) til 1 (svært frustrert / sint /",
      "vil snakke med menneske). Vekt nyere meldinger tyngre.",
      "",
      "Returner KUN gyldig JSON: { \"score\": number (0-1), \"reason\": string }",
    ].join("\n"),
    userPromptTemplate: [
      "Siste meldinger fra kunden (eldst først):",
      "{{messages}}",
    ].join("\n"),
    temperature: 0.1,
  },
];

async function seedDefaultTemplates(): Promise<void> {
  for (const t of DEFAULT_TEMPLATES) {
    const existing = await db
      .select({ id: aiPromptTemplates.id, userPromptTemplate: aiPromptTemplates.userPromptTemplate, version: aiPromptTemplates.version, isActive: aiPromptTemplates.isActive })
      .from(aiPromptTemplates)
      .where(eq(aiPromptTemplates.key, t.key))
      .orderBy(desc(aiPromptTemplates.version));
    if (existing.length > 0) {
      // Task #2466 — bump helpdesk_orb_reply til ny versjon hvis ingen
      // versjon i DB inneholder {{kbContext}}-variabelen. Idempotent —
      // kjører bare første gang etter oppgradering.
      if (
        t.key === "helpdesk_orb_reply" &&
        !existing.some((row) => row.userPromptTemplate.includes("{{kbContext}}"))
      ) {
        const nextVersion = (existing[0]?.version ?? 0) + 1;
        await db.update(aiPromptTemplates)
          .set({ isActive: false })
          .where(eq(aiPromptTemplates.key, t.key));
        await db.insert(aiPromptTemplates).values({
          key: t.key, version: nextVersion, name: t.name, description: t.description,
          model: t.model, systemPrompt: t.systemPrompt, userPromptTemplate: t.userPromptTemplate,
          temperature: t.temperature, isActive: true, createdBy: null,
        });
        logger.info(TAG, "Bumped helpdesk_orb_reply to include kbContext", { version: nextVersion });
      }
      continue;
    }
    await db.insert(aiPromptTemplates).values({
      key: t.key,
      version: 1,
      name: t.name,
      description: t.description,
      model: t.model,
      systemPrompt: t.systemPrompt,
      userPromptTemplate: t.userPromptTemplate,
      temperature: t.temperature,
      isActive: true,
      createdBy: null,
    });
  }
}

// =====================================================================
// Lookup + invocation
// =====================================================================

export async function getActiveTemplate(key: string): Promise<AiPromptTemplate | null> {
  await ensureAiPromptTables();
  const rows = await db
    .select()
    .from(aiPromptTemplates)
    .where(and(eq(aiPromptTemplates.key, key), eq(aiPromptTemplates.isActive, true)))
    .orderBy(desc(aiPromptTemplates.version))
    .limit(1);
  return rows[0] ?? null;
}

export async function listTemplates(): Promise<AiPromptTemplate[]> {
  await ensureAiPromptTables();
  return db
    .select()
    .from(aiPromptTemplates)
    .orderBy(aiPromptTemplates.key, desc(aiPromptTemplates.version));
}

export async function listVersionsForKey(key: string): Promise<AiPromptTemplate[]> {
  await ensureAiPromptTables();
  return db
    .select()
    .from(aiPromptTemplates)
    .where(eq(aiPromptTemplates.key, key))
    .orderBy(desc(aiPromptTemplates.version));
}

export interface CreateVersionInput {
  key: string;
  name: string;
  description?: string | null;
  model: string;
  systemPrompt: string;
  userPromptTemplate: string;
  temperature: number;
  createdBy?: string | null;
  setActive?: boolean;
}

/** Lager ny versjon (immutable) — auto-bumper version og setter aktiv. */
export async function createNewVersion(input: CreateVersionInput): Promise<AiPromptTemplate> {
  await ensureAiPromptTables();
  const existing = await db
    .select({ version: aiPromptTemplates.version })
    .from(aiPromptTemplates)
    .where(eq(aiPromptTemplates.key, input.key))
    .orderBy(desc(aiPromptTemplates.version))
    .limit(1);
  const nextVersion = (existing[0]?.version ?? 0) + 1;
  const setActive = input.setActive !== false;
  if (setActive) {
    // Deaktiver alle gamle versjoner med samme key.
    await db
      .update(aiPromptTemplates)
      .set({ isActive: false })
      .where(eq(aiPromptTemplates.key, input.key));
  }
  const [row] = await db
    .insert(aiPromptTemplates)
    .values({
      key: input.key,
      version: nextVersion,
      name: input.name,
      description: input.description ?? null,
      model: input.model,
      systemPrompt: input.systemPrompt,
      userPromptTemplate: input.userPromptTemplate,
      temperature: input.temperature,
      isActive: setActive,
      createdBy: input.createdBy ?? null,
    })
    .returning();
  return row;
}

/** Deaktiver alle versjoner for en key (toggle av). */
export async function deactivateKey(key: string): Promise<void> {
  await ensureAiPromptTables();
  await db
    .update(aiPromptTemplates)
    .set({ isActive: false })
    .where(eq(aiPromptTemplates.key, key));
}

/** Aktiver siste versjon for en key (toggle på når ingen er aktiv). */
export async function activateLatestVersion(key: string): Promise<AiPromptTemplate | null> {
  await ensureAiPromptTables();
  const rows = await db
    .select({ version: aiPromptTemplates.version })
    .from(aiPromptTemplates)
    .where(eq(aiPromptTemplates.key, key))
    .orderBy(desc(aiPromptTemplates.version))
    .limit(1);
  if (rows.length === 0) return null;
  return activateVersion(key, rows[0].version);
}

/** Rollback: pek aktiv-pekeren tilbake til en eksisterende versjon. */
export async function activateVersion(key: string, version: number): Promise<AiPromptTemplate | null> {
  await ensureAiPromptTables();
  await db
    .update(aiPromptTemplates)
    .set({ isActive: false })
    .where(eq(aiPromptTemplates.key, key));
  const [row] = await db
    .update(aiPromptTemplates)
    .set({ isActive: true })
    .where(and(eq(aiPromptTemplates.key, key), eq(aiPromptTemplates.version, version)))
    .returning();
  return row ?? null;
}

/** Variabel-substitusjon: {{name}} → vars[name] (manglende = tom string). */
export function renderTemplate(template: string, vars: Record<string, unknown>): string {
  return template.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_, key: string) => {
    const value = vars[key];
    if (value === undefined || value === null) return "";
    if (typeof value === "string") return value;
    return JSON.stringify(value);
  });
}

// Estimert kost (øre) per 1k tokens. Konservative tall fra OpenAI-prising
// per Q4 2025 — brukes til intern dashboard, ikke fakturering.
const COST_PER_1K_INPUT_ORE: Record<string, { input: number; output: number }> = {
  "gpt-4o": { input: 2.5, output: 10 },
  "gpt-4o-mini": { input: 0.15, output: 0.6 },
};

function estimateCostOre(model: string, inputTokens: number, outputTokens: number): number {
  // USD-cents → øre med ca 10x kurs (USD→NOK ~10). Vi runder opp så
  // dashboard-tallene aldri underrapporterer kost.
  const rates = COST_PER_1K_INPUT_ORE[model] ?? COST_PER_1K_INPUT_ORE["gpt-4o-mini"];
  const usdMicro =
    (inputTokens / 1000) * rates.input * 1000 +
    (outputTokens / 1000) * rates.output * 1000;
  return Math.ceil(usdMicro / 100); // mikro-cent → øre tilnærming
}

// Task #2380 — best-effort JSON-ekstraksjon for prompts som forventer JSON.
// Anthropic støtter ikke `response_format: json_object`, så modellen kan
// returnere tekst med JSON-blokk (evt. innpakket i ```json ... ```).
function extractJson(text: string): unknown | null {
  if (!text) return null;
  try { return JSON.parse(text); } catch { /* fall through */ }
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence?.[1]) {
    try { return JSON.parse(fence[1].trim()); } catch { /* fall through */ }
  }
  const first = text.indexOf("{");
  const last = text.lastIndexOf("}");
  if (first >= 0 && last > first) {
    try { return JSON.parse(text.slice(first, last + 1)); } catch { /* fall through */ }
  }
  return null;
}

export interface RunTemplateInput {
  key: string;
  variables: Record<string, unknown>;
  frontId?: string | null;
  expectJson?: boolean;
  // Override kun for "Test"-knappen i admin (kjører med utkast-prompt).
  overrideTemplate?: AiPromptTemplate;
}

export interface RunTemplateResult {
  text: string;
  parsed: unknown;
  template: AiPromptTemplate;
  inputTokens: number;
  outputTokens: number;
  latencyMs: number;
  costOre: number;
}

export async function runTemplate(input: RunTemplateInput): Promise<RunTemplateResult> {
  await ensureAiPromptTables();
  const template =
    input.overrideTemplate ?? (await getActiveTemplate(input.key));
  if (!template) {
    throw new Error(`AI-prompt-template '${input.key}' finnes ikke.`);
  }
  const userPrompt = renderTemplate(template.userPromptTemplate, input.variables);
  const startedAt = Date.now();
  let text = "";
  let inputTokens = 0;
  let outputTokens = 0;
  let success = true;
  let errorMessage: string | null = null;
  try {
    // Task #2380 — gå via callAI så vi får Anthropic→OpenAI failover ved
    // overload/credit-feil. systemPrompt forsterkes med JSON-instruks for
    // Anthropic siden den ikke støtter response_format=json_object.
    const { callAI } = await import("../ai-provider");
    const systemPrompt = input.expectJson
      ? `${template.systemPrompt}\n\nReturner KUN gyldig JSON, uten forklaringstekst og uten markdown-fences.`
      : template.systemPrompt;
    const resp = await callAI({
      model: template.model,
      maxTokens: 1500,
      messages: [{ role: "user", content: userPrompt }],
      system: systemPrompt,
      temperature: template.temperature,
      frontId: input.frontId ?? null,
    });
    text = resp.text;
    inputTokens = resp.inputTokens;
    outputTokens = resp.outputTokens;
  } catch (err) {
    success = false;
    errorMessage = String(err instanceof Error ? err.message : err).slice(0, 500);
    throw err;
  } finally {
    const latencyMs = Date.now() - startedAt;
    const costOre = estimateCostOre(template.model, inputTokens, outputTokens);
    try {
      await db.insert(aiPromptInvocations).values({
        templateId: template.id,
        templateKey: template.key,
        templateVersion: template.version,
        inputTokens,
        outputTokens,
        costOre,
        latencyMs,
        success,
        errorMessage,
        frontId: input.frontId ?? null,
      });
    } catch (logErr) {
      logger.warn(TAG, "kunne ikke logge invokasjon", { err: String(logErr) });
    }
  }
  let parsed: unknown = null;
  if (input.expectJson && text) {
    parsed = extractJson(text);
  }
  const latencyMs = Date.now() - startedAt;
  const costOre = estimateCostOre(template.model, inputTokens, outputTokens);
  return { text, parsed, template, inputTokens, outputTokens, latencyMs, costOre };
}

export interface PromptStats {
  invocations: number;
  successCount: number;
  failureCount: number;
  avgInputTokens: number;
  avgOutputTokens: number;
  avgCostOre: number;
  avgLatencyMs: number;
  totalCostOre: number;
}

export async function getPromptStats(key: string, days: number): Promise<PromptStats> {
  await ensureAiPromptTables();
  const since = new Date(Date.now() - Math.max(1, days) * 24 * 60 * 60 * 1000);
  const rows = await db
    .select()
    .from(aiPromptInvocations)
    .where(
      and(
        eq(aiPromptInvocations.templateKey, key),
        gte(aiPromptInvocations.occurredAt, since),
      ),
    );
  const n = rows.length;
  if (n === 0) {
    return {
      invocations: 0,
      successCount: 0,
      failureCount: 0,
      avgInputTokens: 0,
      avgOutputTokens: 0,
      avgCostOre: 0,
      avgLatencyMs: 0,
      totalCostOre: 0,
    };
  }
  const sum = rows.reduce(
    (acc, r) => {
      acc.input += r.inputTokens;
      acc.output += r.outputTokens;
      acc.cost += r.costOre;
      acc.latency += r.latencyMs;
      acc.success += r.success ? 1 : 0;
      return acc;
    },
    { input: 0, output: 0, cost: 0, latency: 0, success: 0 },
  );
  return {
    invocations: n,
    successCount: sum.success,
    failureCount: n - sum.success,
    avgInputTokens: Math.round(sum.input / n),
    avgOutputTokens: Math.round(sum.output / n),
    avgCostOre: Math.round(sum.cost / n),
    avgLatencyMs: Math.round(sum.latency / n),
    totalCostOre: sum.cost,
  };
}

export const _internal = { DEFAULT_TEMPLATES, estimateCostOre };
