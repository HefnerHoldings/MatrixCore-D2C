// Integrasjonstest for tilbake-komme-flyten: materialize → enqueue → approve.
// Bruker ekte Postgres + skipper rent når DATABASE_URL ikke er satt.

import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { eq } from "drizzle-orm";
import { db } from "../db";
import {
  surveys,
  surveyVersions,
  surveyResponses,
  surveyOpenOffers,
  surveyUgcSubmissions,
  surveyApprovalQueue,
  surveyApprovalAudit,
  fronts,
} from "@shared/schema";
import {
  materializeOpenOffersForResponse,
  enqueueUgcForApproval,
  logApprovalAudit,
  loadOpenOfferByTokenId,
} from "./survey-offers-service";
import { ensureSurveyOfferTables } from "./survey-offers-ensure";
import { verifyResumeToken } from "./survey-resume-token";

const SHOULD_SKIP = !process.env.DATABASE_URL;

describe("survey-offers-flow integration", { skip: SHOULD_SKIP }, () => {
  let frontId: string;
  let surveyId: string;
  let versionId: string;
  let responseId: string;
  const createdResponses: string[] = [];
  const createdSurveys: string[] = [];
  const createdFronts: string[] = [];

  before(async () => {
    await ensureSurveyOfferTables();
    const [front] = await db
      .insert(fronts)
      .values({ slug: `t844-${Date.now()}`, name: "T844 test front" })
      .returning();
    frontId = front.id;
    createdFronts.push(frontId);

    const [survey] = await db
      .insert(surveys)
      .values({ frontId, slug: `t844-${Date.now()}`, title: "T844 survey", status: "active" })
      .returning();
    surveyId = survey.id;
    createdSurveys.push(surveyId);

    const graph = {
      nodes: [
        { id: "trigger", kind: "trigger" },
        {
          id: "act1",
          kind: "action",
          actionPayload: { openOffer: "image" },
        },
      ],
      edges: [{ from: "trigger", to: "act1" }],
    };
    const [version] = await db
      .insert(surveyVersions)
      .values({ surveyId, version: 1, graphJson: graph as unknown as Record<string, unknown>, publishedAt: new Date() })
      .returning();
    versionId = version.id;

    const [response] = await db
      .insert(surveyResponses)
      .values({
        surveyId,
        versionId,
        invitationId: null,
        frontId,
      })
      .returning();
    responseId = response.id;
    createdResponses.push(responseId);
  });

  after(async () => {
    if (SHOULD_SKIP) return;
    if (createdResponses.length) await db.delete(surveyResponses).where(eq(surveyResponses.id, createdResponses[0]));
    if (createdSurveys.length) {
      await db.delete(surveyVersions).where(eq(surveyVersions.surveyId, createdSurveys[0]));
      await db.delete(surveys).where(eq(surveys.id, createdSurveys[0]));
    }
    if (createdFronts.length) await db.delete(fronts).where(eq(fronts.id, createdFronts[0]));
  });

  it("materializeOpenOffersForResponse oppretter rad + idempotent ved gjenkall", async () => {
    const r1 = await materializeOpenOffersForResponse({
      responseId,
      versionId,
      surveyId,
      frontId,
      invitationId: null,
      customerId: null,
      customerEmail: "kunde@test.no",
      customerPhone: null,
    });
    assert.equal(r1.created.length, 1);
    assert.equal(r1.created[0].offerType, "image");
    assert.equal(r1.created[0].rewardOre, 30000);
    assert.equal(r1.created[0].status, "open");

    const r2 = await materializeOpenOffersForResponse({
      responseId,
      versionId,
      surveyId,
      frontId,
      invitationId: null,
      customerId: null,
      customerEmail: "kunde@test.no",
      customerPhone: null,
    });
    assert.equal(r2.created.length, 0);
    assert.equal(r2.existing.length, 1);
    assert.equal(r2.existing[0].id, r1.created[0].id);
  });

  it("loadOpenOfferByTokenId henter samme tilbud via reconstructed token", async () => {
    const [offer] = await db.select().from(surveyOpenOffers).where(eq(surveyOpenOffers.responseId, responseId)).limit(1);
    assert.ok(offer);
    const tokenId = offer.tokenId;
    const result = await loadOpenOfferByTokenId(tokenId);
    assert.equal(result.ok, true);
    if (result.ok) {
      assert.equal(result.offer.id, offer.id);
      assert.equal(result.surveyTitle, "T844 survey");
    }
  });

  it("enqueueUgcForApproval er idempotent på (kind, subjectId)", async () => {
    const [offer] = await db.select().from(surveyOpenOffers).where(eq(surveyOpenOffers.responseId, responseId)).limit(1);
    const [submission] = await db
      .insert(surveyUgcSubmissions)
      .values({
        offerId: offer.id,
        kind: "image",
        objectPath: "/objects/test/abc",
        mimeType: "image/jpeg",
        fileSizeBytes: 12345,
        consentText: true,
      })
      .returning();
    await enqueueUgcForApproval({ offer, submissionId: submission.id });
    await enqueueUgcForApproval({ offer, submissionId: submission.id });
    const rows = await db.select().from(surveyApprovalQueue).where(eq(surveyApprovalQueue.subjectId, submission.id));
    assert.equal(rows.length, 1, "kun én kø-rad selv ved dobbel enqueue");
    assert.equal(rows[0].status, "pending");
    assert.equal(rows[0].kind, "ugc");
    assert.ok(new Date(rows[0].slaDueAt).getTime() > Date.now() + 6 * 86_400_000);

    await logApprovalAudit({ queueId: rows[0].id, actorId: null, actorName: "system", action: "test" });
    const audit = await db.select().from(surveyApprovalAudit).where(eq(surveyApprovalAudit.queueId, rows[0].id));
    assert.ok(audit.length >= 1);
  });
});
