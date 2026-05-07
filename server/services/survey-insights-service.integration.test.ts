// Integrasjonstest for innsikts-aggregatoren (Task #856).
//
// Seeder en survey + en publisert versjon med tre spørsmål (NPS, star,
// free_text), legger inn responser, invitasjoner og åpne tilbud, og
// verifiserer at computeSurveyInsights regner ut riktig NPS, snitt,
// promoters/detractors og konverterings-rater per reward-tier.
//
// Tester også at buildSurveyInsightsCsv leverer UTF-8 BOM + de riktige
// header-radene (totaler, snitt-per-spørsmål, NPS-trend, tilbuds-
// konvertering, fritekst-feed).

import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { eq } from "drizzle-orm";
import { db } from "../db";
import {
  surveys,
  surveyVersions,
  surveyResponses,
  surveyInvitations,
  surveyOpenOffers,
  surveyUgcSubmissions,
  surveyInterviewIntents,
  fronts,
} from "@shared/schema";
import { ensureSurveyOfferTables } from "./survey-offers-ensure";
import {
  computeSurveyInsights,
  buildSurveyInsightsCsv,
  computeSurveyQuestionFeed,
} from "./survey-insights-service";

const SHOULD_SKIP = !process.env.DATABASE_URL;

describe("survey-insights-service integration", { skip: SHOULD_SKIP }, () => {
  let frontId: string;
  let surveyId: string;
  let versionId: string;
  const offerIds: string[] = [];
  const submissionIds: string[] = [];
  const intentIds: string[] = [];
  const responseIds: string[] = [];
  const invitationIds: string[] = [];
  let surveyRow: typeof surveys.$inferSelect;

  const NPS_QID = "q-nps";
  const STAR_QID = "q-star";
  const FREE_QID = "q-free";

  before(async () => {
    await ensureSurveyOfferTables();

    const [front] = await db
      .insert(fronts)
      .values({ slug: `t856-${Date.now()}`, name: "T856 insights front" })
      .returning();
    frontId = front.id;

    const [survey] = await db
      .insert(surveys)
      .values({ frontId, slug: `t856-${Date.now()}`, title: "T856 innsikt", status: "active" })
      .returning();
    surveyId = survey.id;

    const graph = {
      nodes: [
        { id: "trigger", kind: "trigger" },
        { id: NPS_QID, kind: "question", questionType: "nps", questionText: "Vil du anbefale?" },
        { id: STAR_QID, kind: "question", questionType: "star", questionText: "Hvor fornøyd?" },
        { id: FREE_QID, kind: "question", questionType: "free_text", questionText: "Kommentar?" },
      ],
      edges: [],
    };
    const [version] = await db
      .insert(surveyVersions)
      .values({
        surveyId,
        version: 1,
        graphJson: graph as unknown as Record<string, unknown>,
        publishedAt: new Date(),
      })
      .returning();
    versionId = version.id;

    await db.update(surveys).set({ currentVersionId: versionId }).where(eq(surveys.id, surveyId));
    [surveyRow] = await db.select().from(surveys).where(eq(surveys.id, surveyId)).limit(1);

    // Seed 5 invitasjoner — gir oss en konkret responseRate (5 responser
    // / 5 invitasjoner = 100 %).
    for (let i = 0; i < 5; i += 1) {
      const [inv] = await db
        .insert(surveyInvitations)
        .values({
          surveyId,
          versionId,
          frontId,
          tokenId: `t856-inv-${i}-${Date.now()}`,
          expiresAt: new Date(Date.now() + 30 * 86_400_000),
        })
        .returning();
      invitationIds.push(inv.id);
    }

    // 5 responser med kjent NPS-fordeling:
    //   3 promoters (10, 9, 9) — score >= 9
    //   1 passive  (8)         — score 7..8
    //   1 detractor (3)        — score < 7
    // → NPS = (3 - 1) / 5 * 100 = 40
    // Star-snitt: (5 + 4 + 3 + 4 + 2) / 5 = 3.6
    const responsesSeed: Array<{ nps: number; star: number; free: string; bucket?: string | null }> = [
      { nps: 10, star: 5, free: "Veldig fornøyd!", bucket: "veldig_positiv" },
      { nps: 9,  star: 4, free: "Bra produkt", bucket: "positiv" },
      { nps: 9,  star: 3, free: "OK", bucket: "noytral" },
      { nps: 8,  star: 4, free: "Greit nok", bucket: "noytral" },
      { nps: 3,  star: 2, free: "Dårlig levering", bucket: "krever_oppfolging" },
    ];

    for (const r of responsesSeed) {
      const [row] = await db
        .insert(surveyResponses)
        .values({
          surveyId,
          versionId,
          invitationId: null,
          frontId,
          starScores: { [NPS_QID]: r.nps, [STAR_QID]: r.star } as unknown as Record<string, unknown>,
          freeText: { [FREE_QID]: r.free } as unknown as Record<string, unknown>,
          aiBucket: r.bucket ?? null,
        })
        .returning();
      responseIds.push(row.id);
    }

    // Seed åpne tilbud per tier slik at vi kan asserter konverterings-rater:
    //   image (300 kr): 4 utstedt, 2 submitted (1 godkjent, 1 avvist)
    //   video (500 kr): 2 utstedt, 1 submitted (godkjent)
    //   interview (5000 kr): 2 utstedt, 1 submitted (intervju completed)
    const responseId = responseIds[0];
    async function makeOffer(offerType: "image" | "video" | "interview", rewardOre: number, status: "open" | "submitted") {
      const [o] = await db
        .insert(surveyOpenOffers)
        .values({
          responseId,
          surveyId,
          versionId,
          frontId,
          invitationId: null,
          offerType,
          rewardOre,
          status,
          tokenId: `t856-${offerType}-${rewardOre}-${status}-${Math.random()}`,
          expiresAt: new Date(Date.now() + 30 * 86_400_000),
          submittedAt: status === "submitted" ? new Date() : null,
        })
        .returning();
      offerIds.push(o.id);
      return o;
    }

    // image-tier: 4 issued, 2 submitted (1 approved, 1 rejected)
    const img1 = await makeOffer("image", 30000, "submitted");
    const img2 = await makeOffer("image", 30000, "submitted");
    await makeOffer("image", 30000, "open");
    await makeOffer("image", 30000, "open");
    const [imgSub1] = await db
      .insert(surveyUgcSubmissions)
      .values({
        offerId: img1.id,
        kind: "image",
        objectPath: "/objects/test/img1",
        consentText: true,
        moderationStatus: "approved",
      })
      .returning();
    submissionIds.push(imgSub1.id);
    const [imgSub2] = await db
      .insert(surveyUgcSubmissions)
      .values({
        offerId: img2.id,
        kind: "image",
        objectPath: "/objects/test/img2",
        consentText: true,
        moderationStatus: "rejected",
      })
      .returning();
    submissionIds.push(imgSub2.id);

    // video-tier: 2 issued, 1 submitted (approved)
    const vid1 = await makeOffer("video", 50000, "submitted");
    await makeOffer("video", 50000, "open");
    const [vidSub] = await db
      .insert(surveyUgcSubmissions)
      .values({
        offerId: vid1.id,
        kind: "video",
        objectPath: "/objects/test/vid1",
        consentText: true,
        moderationStatus: "approved",
      })
      .returning();
    submissionIds.push(vidSub.id);

    // interview-tier: 2 issued, 1 submitted (intervju completed)
    const intv1 = await makeOffer("interview", 0, "submitted");
    await makeOffer("interview", 0, "open");
    const [intent] = await db
      .insert(surveyInterviewIntents)
      .values({
        offerId: intv1.id,
        status: "completed",
      })
      .returning();
    intentIds.push(intent.id);
  });

  after(async () => {
    if (SHOULD_SKIP) return;
    for (const id of intentIds) await db.delete(surveyInterviewIntents).where(eq(surveyInterviewIntents.id, id));
    for (const id of submissionIds) await db.delete(surveyUgcSubmissions).where(eq(surveyUgcSubmissions.id, id));
    for (const id of offerIds) await db.delete(surveyOpenOffers).where(eq(surveyOpenOffers.id, id));
    for (const id of responseIds) await db.delete(surveyResponses).where(eq(surveyResponses.id, id));
    for (const id of invitationIds) await db.delete(surveyInvitations).where(eq(surveyInvitations.id, id));
    if (surveyId) {
      await db.update(surveys).set({ currentVersionId: null }).where(eq(surveys.id, surveyId));
      await db.delete(surveyVersions).where(eq(surveyVersions.surveyId, surveyId));
      await db.delete(surveys).where(eq(surveys.id, surveyId));
    }
    if (frontId) await db.delete(fronts).where(eq(fronts.id, frontId));
  });

  it("computeSurveyInsights regner NPS, snitt og bucket-tellinger", async () => {
    const insights = await computeSurveyInsights(surveyRow);

    // Totaler
    assert.equal(insights.totals.invitations, 5);
    assert.equal(insights.totals.responses, 5);
    assert.equal(insights.totals.responseRate, 1);
    // NPS = (3 - 1) / 5 * 100 = 40
    assert.equal(insights.totals.nps, 40);
    assert.equal(insights.totals.promoters, 3);
    assert.equal(insights.totals.passives, 1);
    assert.equal(insights.totals.detractors, 1);
    // krever_oppfolging-bucket = 1
    assert.equal(insights.totals.negativeFollowups, 1);
    // Star-snitt totalt = (5+4+3+4+2)/5 = 3.6
    assert.ok(insights.totals.averageOverall != null);
    assert.ok(Math.abs((insights.totals.averageOverall as number) - 3.6) < 1e-6);

    // Per spørsmål
    const npsQ = insights.perQuestion.find((q) => q.id === NPS_QID);
    assert.ok(npsQ, "NPS-spørsmålet skal være i perQuestion");
    assert.equal(npsQ!.type, "nps");
    assert.equal(npsQ!.npsScore, 40);
    assert.equal(npsQ!.promoters, 3);
    assert.equal(npsQ!.passives, 1);
    assert.equal(npsQ!.detractors, 1);
    assert.equal(npsQ!.count, 5);

    const starQ = insights.perQuestion.find((q) => q.id === STAR_QID);
    assert.ok(starQ);
    assert.equal(starQ!.type, "star");
    assert.equal(starQ!.npsScore, null);
    assert.ok(starQ!.average != null);
    assert.ok(Math.abs((starQ!.average as number) - 3.6) < 1e-6);

    const freeQ = insights.perQuestion.find((q) => q.id === FREE_QID);
    assert.ok(freeQ);
    assert.equal(freeQ!.type, "free_text");
    assert.equal(freeQ!.average, null);
    assert.equal(freeQ!.count, 5);

    // Fritekst-feed (alle 5 har en kommentar)
    assert.equal(insights.freeText.length, 5);
    assert.ok(insights.freeText.every((f) => f.questionId === FREE_QID));
  });

  it("computeSurveyInsights regner konverterings-rate per reward-tier", async () => {
    const insights = await computeSurveyInsights(surveyRow);
    const byType = new Map(insights.offers.map((o) => [o.offerType, o]));

    // image: 4 utstedt, 2 submitted, 1 approved, 1 rejected
    const img = byType.get("image");
    assert.ok(img);
    assert.equal(img!.rewardLabel, "300 kr");
    assert.equal(img!.issued, 4);
    assert.equal(img!.submitted, 2);
    assert.equal(img!.approved, 1);
    assert.equal(img!.rejected, 1);
    assert.equal(img!.conversionRate, 0.5);
    assert.equal(img!.approvalRate, 0.5);

    // video: 2 utstedt, 1 submitted, 1 approved
    const vid = byType.get("video");
    assert.ok(vid);
    assert.equal(vid!.rewardLabel, "500 kr");
    assert.equal(vid!.issued, 2);
    assert.equal(vid!.submitted, 1);
    assert.equal(vid!.approved, 1);
    assert.equal(vid!.conversionRate, 0.5);
    assert.equal(vid!.approvalRate, 1);

    // interview: 2 utstedt, 1 submitted (completed → approved)
    const intv = byType.get("interview");
    assert.ok(intv);
    assert.equal(intv!.rewardLabel, "5000 kr");
    assert.equal(intv!.issued, 2);
    assert.equal(intv!.submitted, 1);
    assert.equal(intv!.approved, 1);
    assert.equal(intv!.conversionRate, 0.5);
    assert.equal(intv!.approvalRate, 1);

    // Tier-rekkefølge (sortert på rewardOre stigende). Interview har
    // rewardOre=0 i offer-radene, men aggregatoren mapper den til
    // 500000-bøtten via tierForOffer — slik at sorteringen blir
    // image (30000) → video (50000) → interview (500000).
    assert.deepEqual(
      insights.offers.map((o) => o.offerType),
      ["image", "video", "interview"],
    );
  });

  it("buildSurveyInsightsCsv returnerer UTF-8 BOM + alle header-rader", async () => {
    const csv = await buildSurveyInsightsCsv(surveyRow);
    assert.ok(csv.startsWith("\uFEFF"), "CSV skal starte med UTF-8 BOM");

    // Påkrevde seksjons-overskrifter (fra survey-insights-service.ts).
    assert.ok(csv.includes("Tilfredshets-undersøkelse 2026 — eksport"));
    assert.ok(csv.includes("Totaler"));
    assert.ok(csv.includes("Felt;Verdi"));
    assert.ok(csv.includes("Snitt per spørsmål / kategori"));
    assert.ok(csv.includes("Spørsmål;Type;Antall svar;Snitt;NPS"));
    assert.ok(csv.includes("NPS-trend (ukentlig)"));
    assert.ok(csv.includes("Periode;Start;Responser;Promoters;Passives;Detractors;NPS"));
    assert.ok(csv.includes("Tilbuds-konvertering"));
    assert.ok(csv.includes("Tilbud;Belønning;Utstedt;Innsendt;Godkjent;Avvist;Konvertering;Godkjenningsrate"));
    assert.ok(csv.includes("Fritekst-svar"));
    assert.ok(csv.includes("Tidspunkt;Spørsmål;Sentiment;Tekst"));

    // Verifiser at totaler-blokken inneholder de seedet tallene.
    assert.ok(csv.includes("Invitasjoner;5"));
    assert.ok(csv.includes("Responser;5"));
    assert.ok(csv.includes("NPS;40"));
    assert.ok(csv.includes("Promoters;3"));
    assert.ok(csv.includes("Detractors;1"));
  });
});

// =============================================================
// Task #874 — Per-spørsmål-aggregat MÅ keyes på (versionId, questionId).
// To versjoner som gjenbruker samme questionId med ulik tekst/type
// skal aldri kollapses til én rad — verken i metadata eller score.
// =============================================================
describe("computeSurveyQuestionFeed: aggregering per (versionId, questionId)", { skip: SHOULD_SKIP }, () => {
  let frontId: string;
  let surveyId: string;
  const versionIds: string[] = [];
  const SHARED_QID = "q-shared";

  before(async () => {
    const [front] = await db
      .insert(fronts)
      .values({ slug: `t874-${Date.now()}`, name: "T874 versjons-isolat" })
      .returning();
    frontId = front.id;

    const [survey] = await db
      .insert(surveys)
      .values({ frontId, slug: `t874-${Date.now()}`, title: "T874", status: "active" })
      .returning();
    surveyId = survey.id;

    // V1: SHARED_QID = star (1..5), tekst A.
    const [v1] = await db
      .insert(surveyVersions)
      .values({
        surveyId,
        version: 1,
        graphJson: {
          nodes: [
            { id: SHARED_QID, kind: "question", questionType: "star", questionText: "Hvor fornøyd? (V1)" },
          ],
          edges: [],
        } as unknown as Record<string, unknown>,
        publishedAt: new Date(),
      })
      .returning();
    versionIds.push(v1.id);

    // V2: SAMME SHARED_QID, men nå er det et NPS-spørsmål med ny tekst.
    const [v2] = await db
      .insert(surveyVersions)
      .values({
        surveyId,
        version: 2,
        graphJson: {
          nodes: [
            { id: SHARED_QID, kind: "question", questionType: "nps", questionText: "Vil du anbefale? (V2)" },
          ],
          edges: [],
        } as unknown as Record<string, unknown>,
        publishedAt: new Date(),
      })
      .returning();
    versionIds.push(v2.id);

    // En respons mot V1 (star=2) og en mot V2 (nps=10) — innenfor nåværende vindu.
    const now = new Date();
    await db.insert(surveyResponses).values([
      {
        surveyId,
        versionId: v1.id,
        frontId,
        starScores: { [SHARED_QID]: 2 } as unknown as Record<string, number>,
        freeText: {} as unknown as Record<string, string>,
        choices: {} as unknown as Record<string, unknown>,
        completedAt: new Date(now.getTime() - 1 * 24 * 60 * 60 * 1000),
      },
      {
        surveyId,
        versionId: v2.id,
        frontId,
        starScores: { [SHARED_QID]: 10 } as unknown as Record<string, number>,
        freeText: {} as unknown as Record<string, string>,
        choices: {} as unknown as Record<string, unknown>,
        completedAt: new Date(now.getTime() - 2 * 24 * 60 * 60 * 1000),
      },
    ]);
  });

  after(async () => {
    await db.delete(surveyResponses).where(eq(surveyResponses.surveyId, surveyId));
    for (const vId of versionIds) {
      await db.delete(surveyVersions).where(eq(surveyVersions.id, vId));
    }
    await db.delete(surveys).where(eq(surveys.id, surveyId));
    await db.delete(fronts).where(eq(fronts.id, frontId));
  });

  it("samme questionId i to versjoner gir to separate rader (ulik tekst/type/snitt)", async () => {
    const result = await computeSurveyQuestionFeed({ frontId, weeks: 4 });
    const rows = result.questions;
    assert.equal(rows.length, 2, "to versjoner = to separate rader");

    const v1Row = rows.find((r) => r.text.includes("(V1)"));
    const v2Row = rows.find((r) => r.text.includes("(V2)"));
    assert.ok(v1Row, "V1-raden må finnes med original-tekst");
    assert.ok(v2Row, "V2-raden må finnes med ny tekst");

    assert.equal(v1Row!.type, "star");
    assert.equal(v2Row!.type, "nps");

    // Snittene skal ikke være sammenslått: V1=2, V2=10. Hvis aggregeringen
    // hadde brukt kun questionId ville begge rader vist (2+10)/2 = 6.
    assert.equal(v1Row!.current, 2, "V1-snitt skal kun inneholde V1-respons");
    assert.equal(v2Row!.current, 10, "V2-snitt skal kun inneholde V2-respons");
    assert.equal(v1Row!.responseCount, 1);
    assert.equal(v2Row!.responseCount, 1);

    // Display-id skal være komposittnøkkel (versionId::questionId), slik at
    // React-keys forblir unike og data-testid kan fortsatt brukes.
    assert.ok(v1Row!.id.endsWith(`::${SHARED_QID}`));
    assert.ok(v2Row!.id.endsWith(`::${SHARED_QID}`));
    assert.notEqual(v1Row!.id, v2Row!.id, "id-er må være ulike på tvers av versjoner");
  });
});
