// Seed Ditt Selskap kunde-tilfredshets-undersøkelse 2026 (idempotent).
//
// Kjøres manuelt: `npx tsx scripts/seed-vita-pura-satisfaction-survey.ts`

import { and, eq } from "drizzle-orm";
import { db } from "../server/db";
import { logger } from "../server/logger";
import {
  fronts,
  surveys,
  surveyVersions,
  surveyQuestionLibrary,
} from "../shared/schema";
import { ensureSurveyTables } from "../server/services/surveys-ensure";
import { validateSurveyGraph, parseSurveyGraph } from "../server/services/surveys-graph";
import { setFrontFeaturesBulk } from "../server/services/front-features";
import {
  VITA_PURA_CATEGORIES,
  VITA_PURA_CATEGORY_LABELS,
  VITA_PURA_FRONT_SLUGS,
  type VitaPuraCategory,
} from "../server/services/vita-pura-product-categories";

const USE_CASES: Record<VitaPuraCategory, string[]> = {
  royal_tan: ["Naturlig brunfarge", "Hud-glød før ferie", "Daglig hud-støtte", "Annet"],
  alpha_man: ["Energi og overskudd", "Trening og restitusjon", "Fokus og mental ytelse", "Vitalitet", "Annet"],
  royal_burner: ["Vektreduksjon", "Energi gjennom dagen", "Appetittkontroll", "Trening", "Annet"],
  vita_woman: ["Hormon-balanse", "Hud, hår og negler", "Energi", "Restitusjon", "Annet"],
  virena: ["Daglig fukt", "Anti-aldring", "Sensitiv hud", "Glød", "Annet"],
  jerngryter: ["Hverdagsmat", "Lavt vedlikehold", "Naturlig non-stick", "Gave", "Annet"],
};

const SURVEY_SLUG = "tilfredshets-undersokelse-2026";
const SURVEY_TITLE = "Ditt Selskap tilfredshets-undersøkelse 2026";

interface QLibSeed {
  category: string;
  questionType: "star" | "nps" | "single_choice" | "multi_choice" | "free_text";
  questionText: string;
  questionOptions?: string[];
  weight?: number;
  tags?: string[];
}

// 6 spørsmål per kategori = 36 totalt; en blanding av star/multi/free_text.
const QUESTION_LIBRARY: QLibSeed[] = [];
for (const catId of VITA_PURA_CATEGORIES) {
  const label = VITA_PURA_CATEGORY_LABELS[catId];
  QUESTION_LIBRARY.push(
    {
      category: catId,
      questionType: "star",
      questionText: `Hvor fornøyd er du med ${label}?`,
      weight: 100,
      tags: ["satisfaction", "core"],
    },
    {
      category: catId,
      questionType: "nps",
      questionText: `Hvor sannsynlig er det at du anbefaler ${label} til en venn? (0-10)`,
      weight: 95,
      tags: ["nps"],
    },
    {
      category: catId,
      questionType: "single_choice",
      questionText: `Har du opplevd ønsket effekt av ${label}?`,
      questionOptions: ["Ja, tydelig", "Litt", "Ikke enda", "Vet ikke"],
      weight: 90,
      tags: ["effect"],
    },
    {
      category: catId,
      questionType: "multi_choice",
      questionText: `Hva har du brukt ${label} for? (velg alt som passer)`,
      questionOptions: USE_CASES[catId],
      weight: 80,
      tags: ["use_case"],
    },
    {
      category: catId,
      questionType: "free_text",
      questionText: `Hva er det viktigste vi kan forbedre ved ${label}?`,
      weight: 70,
      tags: ["improvement", "free_text"],
    },
    {
      category: catId,
      questionType: "single_choice",
      questionText: `Vil du fortsette å bruke ${label}?`,
      questionOptions: ["Ja, helt sikkert", "Sannsynligvis", "Usikker", "Nei"],
      weight: 65,
      tags: ["retention"],
    },
  );
}

async function seedQuestionLibrary(): Promise<{ inserted: number; skipped: number }> {
  let inserted = 0;
  let skipped = 0;
  for (const q of QUESTION_LIBRARY) {
    const sourceKey = `seed:vita-pura:${q.category}:${q.questionType}:${q.questionText.slice(0, 40)}`;
    try {
      const result = await db
        .insert(surveyQuestionLibrary)
        .values({
          frontId: null,
          category: q.category,
          questionType: q.questionType,
          questionText: q.questionText,
          questionOptions: q.questionOptions ?? [],
          tags: q.tags ?? [],
          weight: q.weight ?? 50,
          locale: "nb-NO",
          sourceKey,
        })
        .onConflictDoNothing({ target: surveyQuestionLibrary.sourceKey })
        .returning({ id: surveyQuestionLibrary.id });
      if (result.length > 0) inserted++;
      else skipped++;
    } catch (err) {
      logger.warn("SeedVitaPuraSurvey", "library insert feilet", { sourceKey, err: String(err) });
      skipped++;
    }
  }
  return { inserted, skipped };
}

function buildGraph() {
  // Hovedgraf:
  //   trigger → 5 spørsmål → logic_negative
  //     - true (overall ≤ 2)  → act_followup (100 kr + support-køen, ingen UGC)
  //     - false               → logic_very_positive (overall ≥ 5?)
  //         - true  → act_thanks_5  → offer_image_5  → offer_video → offer_interview
  //         - false → act_thanks_3_4 → offer_image_3_4
  //
  // Universalt 100 kr-takke-kort på BÅDE positiv og negativ branch
  // (autoIssueOre=10000 på act_followup, act_thanks_5, act_thanks_3_4).
  // q_recommend er en NPS-node (0-10); submit-API tar imot verdien i
  // `starScores`-objektet (utvidet til 0-10).
  return {
    meta: { campaign: "vita_pura_satisfaction_2026" },
    nodes: [
      {
        id: "n_trigger",
        kind: "trigger",
        position: { x: 0, y: 0 },
        triggerKind: "post_purchase",
        delayHours: 24 * 30,
        label: "30 dager etter kjøp",
      },
      {
        id: "q_overall",
        kind: "question",
        position: { x: 200, y: 0 },
        questionType: "star",
        questionText: "Hvor fornøyd er du totalt med Ditt Selskap?",
        required: true,
      },
      {
        id: "q_effect",
        kind: "question",
        position: { x: 400, y: 0 },
        questionType: "single_choice",
        questionText: "Har du opplevd ønsket effekt?",
        questionOptions: ["Ja, tydelig", "Litt", "Ikke enda", "Vet ikke"],
        required: true,
      },
      {
        id: "q_recommend",
        kind: "question",
        position: { x: 600, y: 0 },
        questionType: "nps",
        questionText: "Hvor sannsynlig er det at du anbefaler oss til en venn? (0-10)",
        required: true,
      },
      {
        id: "q_improve",
        kind: "question",
        position: { x: 800, y: 0 },
        questionType: "free_text",
        questionText: "Hva er det viktigste vi kan forbedre?",
        required: false,
      },
      {
        id: "q_continue",
        kind: "question",
        position: { x: 1000, y: 0 },
        questionType: "single_choice",
        questionText: "Vil du fortsette å bruke Ditt Selskap?",
        questionOptions: ["Ja", "Sannsynligvis", "Usikker", "Nei"],
        required: true,
      },
      {
        id: "logic_negative",
        kind: "logic",
        position: { x: 1200, y: 0 },
        logicQuestionId: "q_overall",
        logicOperator: "lte",
        logicValue: "2",
        label: "Negativt svar?",
      },
      {
        id: "logic_very_positive",
        kind: "logic",
        position: { x: 1400, y: 60 },
        logicQuestionId: "q_overall",
        logicOperator: "gte",
        logicValue: "5",
        label: "Veldig positivt (5★)?",
      },
      {
        id: "act_followup",
        kind: "action",
        position: { x: 1400, y: -120 },
        actionKind: "thank_you",
        label: "Negativt: 100 kr + support kontakter",
        // Universalt 100 kr-kort også på negativ branch + flagg som
        // setter invitasjonen i support-køen for manuell oppfølging.
        actionPayload: {
          autoIssueOre: 10000,
          frontScope: "global",
          sendTemplate: "survey_followup_negative",
          supportQueue: true,
        },
      },
      {
        id: "act_thanks_5",
        kind: "action",
        position: { x: 1600, y: 0 },
        actionKind: "thank_you",
        label: "Takk + 100 kr (5★ branch)",
        actionPayload: { autoIssueOre: 10000, frontScope: "global" },
      },
      {
        id: "act_thanks_3_4",
        kind: "action",
        position: { x: 1600, y: 140 },
        actionKind: "thank_you",
        label: "Takk + 100 kr (3-4★ branch)",
        actionPayload: { autoIssueOre: 10000, frontScope: "global" },
      },
      {
        id: "offer_image_3_4",
        kind: "action",
        position: { x: 1800, y: 140 },
        actionKind: "thank_you",
        label: "Tilbud: bilde 300 kr (3-4★)",
        actionPayload: { openOffer: "image", rewardOre: 30000 },
      },
      {
        id: "offer_image_5",
        kind: "action",
        position: { x: 1800, y: 0 },
        actionKind: "thank_you",
        label: "Tilbud: bilde 300 kr (5★)",
        actionPayload: { openOffer: "image", rewardOre: 30000 },
      },
      {
        id: "offer_video",
        kind: "action",
        position: { x: 2000, y: 0 },
        actionKind: "thank_you",
        label: "Tilbud: video 500 kr (kun 5★)",
        actionPayload: { openOffer: "video", rewardOre: 50000 },
      },
      {
        id: "offer_interview",
        kind: "action",
        position: { x: 2200, y: 0 },
        actionKind: "thank_you",
        label: "Tilbud: intervju 5000 kr/årsforbruk (kun 5★)",
        actionPayload: { openOffer: "interview", rewardOre: 0, manualReward: "5000kr_arsforbruk" },
      },
    ],
    edges: [
      { id: "e1", source: "n_trigger", target: "q_overall" },
      { id: "e2", source: "q_overall", target: "q_effect" },
      { id: "e3", source: "q_effect", target: "q_recommend" },
      { id: "e4", source: "q_recommend", target: "q_improve" },
      { id: "e5", source: "q_improve", target: "q_continue" },
      { id: "e6", source: "q_continue", target: "logic_negative" },
      { id: "e7", source: "logic_negative", target: "act_followup", sourceHandle: "true" },
      { id: "e8", source: "logic_negative", target: "logic_very_positive", sourceHandle: "false" },
      // 5★ branch: 100 kr → bilde 300 kr → video 500 kr → intervju 5000 kr
      { id: "e9", source: "logic_very_positive", target: "act_thanks_5", sourceHandle: "true" },
      { id: "e10", source: "act_thanks_5", target: "offer_image_5" },
      { id: "e11", source: "offer_image_5", target: "offer_video" },
      { id: "e12", source: "offer_video", target: "offer_interview" },
      // 3-4★ branch: 100 kr → kun bilde 300 kr (intet video, intet intervju)
      { id: "e13", source: "logic_very_positive", target: "act_thanks_3_4", sourceHandle: "false" },
      { id: "e14", source: "act_thanks_3_4", target: "offer_image_3_4" },
    ],
  };
}

function buildAndValidateGraph() {
  const graph = parseSurveyGraph(buildGraph());
  const v = validateSurveyGraph(graph);
  if (!v.ok) {
    const detail = v.issues.map((i) => `[${i.severity}] ${i.nodeId ?? "-"}: ${i.message}`).join("; ");
    throw new Error(`Ditt Selskap survey-graf er ugyldig: ${detail}`);
  }
  return graph;
}

async function publishSurveyForFront(frontId: string): Promise<{ surveyId: string; versionId: string; created: boolean }> {
  // Finn eksisterende eller opprett.
  const [existing] = await db
    .select()
    .from(surveys)
    .where(and(eq(surveys.frontId, frontId), eq(surveys.slug, SURVEY_SLUG)))
    .limit(1);

  let surveyId: string;
  let nextVersion: number;
  let created = false;
  if (existing) {
    surveyId = existing.id;
    const versions = await db
      .select({ version: surveyVersions.version })
      .from(surveyVersions)
      .where(eq(surveyVersions.surveyId, surveyId));
    nextVersion = versions.reduce((m, v) => Math.max(m, v.version), 0) + 1;
  } else {
    const [row] = await db
      .insert(surveys)
      .values({
        frontId,
        slug: SURVEY_SLUG,
        title: SURVEY_TITLE,
        description: "Ditt Selskap kunde-tilfredshets-undersøkelse 2026",
        status: "published",
      })
      .returning({ id: surveys.id });
    surveyId = row.id;
    nextVersion = 1;
    created = true;
  }

  // Hvis det allerede finnes en publisert versjon med riktig graf-fingerprint,
  // hopp over for idempotens. Vi sjekker enkelt på antall noder/edges + slug.
  if (existing?.currentVersionId) {
    const [curr] = await db
      .select()
      .from(surveyVersions)
      .where(eq(surveyVersions.id, existing.currentVersionId))
      .limit(1);
    const graph = buildAndValidateGraph();
    const cur = (curr?.graphJson ?? {}) as { nodes?: unknown[]; edges?: unknown[] };
    if (Array.isArray(cur.nodes) && cur.nodes.length === graph.nodes.length && Array.isArray(cur.edges) && cur.edges.length === graph.edges.length) {
      return { surveyId, versionId: existing.currentVersionId, created };
    }
  }

  const graph = buildAndValidateGraph();
  const [version] = await db
    .insert(surveyVersions)
    .values({
      surveyId,
      version: nextVersion,
      graphJson: graph,
      checklistJson: {
        consentText: true,
        rewardUnder1000: true,
        ageGate18: false,
        termsPage: true,
      },
      publishedAt: new Date(),
      publishedBy: "seed",
    })
    .returning({ id: surveyVersions.id });

  await db
    .update(surveys)
    .set({ status: "published", currentVersionId: version.id, updatedAt: new Date() })
    .where(eq(surveys.id, surveyId));

  return { surveyId, versionId: version.id, created };
}

export async function seedVitaPuraSatisfactionSurvey(): Promise<{
  fronts: number;
  questionsInserted: number;
  questionsSkipped: number;
  surveys: Array<{ frontId: string; surveyId: string; created: boolean }>;
}> {
  await ensureSurveyTables();

  const lib = await seedQuestionLibrary();
  logger.info("SeedVitaPuraSurvey", `Spørsmål-bibliotek: inserted=${lib.inserted} skipped=${lib.skipped}`);

  const { inArray: inArrayOp } = await import("drizzle-orm");
  const vitaPuraFronts = await db
    .select()
    .from(fronts)
    .where(inArrayOp(fronts.slug, [...VITA_PURA_FRONT_SLUGS]));
  if (vitaPuraFronts.length === 0) {
    logger.warn("SeedVitaPuraSurvey", `Ingen Ditt Selskap-fronter funnet (forventet en av: ${VITA_PURA_FRONT_SLUGS.join(", ")}). Hopp over publisering.`);
  } else {
    const found = vitaPuraFronts.map((f) => f.slug).sort().join(", ");
    logger.info("SeedVitaPuraSurvey", `Fant ${vitaPuraFronts.length} Ditt Selskap-front(er): ${found}`);
  }

  const out: Array<{ frontId: string; surveyId: string; created: boolean }> = [];
  for (const f of vitaPuraFronts) {
    const r = await publishSurveyForFront(f.id);
    out.push({ frontId: f.id, surveyId: r.surveyId, created: r.created });
    await setFrontFeaturesBulk(
      f.id,
      [
        { key: "survey_builder", isEnabled: true },
        { key: "survey_ai_assistant", isEnabled: true },
        { key: "gift_card_balance_system", isEnabled: true },
        { key: "vita_pura_satisfaction_survey_2026", isEnabled: true },
      ],
      "seed",
    );
  }

  return {
    fronts: vitaPuraFronts.length,
    questionsInserted: lib.inserted,
    questionsSkipped: lib.skipped,
    surveys: out,
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  seedVitaPuraSatisfactionSurvey()
    .then((r) => {
      // eslint-disable-next-line no-console
      console.log("Seed fullført:", JSON.stringify(r, null, 2));
      process.exit(0);
    })
    .catch((err) => {
      // eslint-disable-next-line no-console
      console.error("Seed feilet:", err);
      process.exit(1);
    });
}
