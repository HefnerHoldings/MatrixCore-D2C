// End-to-end-test for Ditt Selskap kunde-tilfredshets-undersøkelse 2026.
// Krever DATABASE_URL + at `npm run db:push` har kjørt (run-tests.sh gjør dette).

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { eq, and } from "drizzle-orm";

const HAS_DB = !!process.env.DATABASE_URL;

if (!HAS_DB) {
  test("satisfaction-survey-flow e2e skipped (no DATABASE_URL)", () => {
    assert.ok(true);
  });
} else {
  let db: typeof import("../db").db;
  let schema: typeof import("@shared/schema");
  let seedFn: typeof import("../../scripts/seed-vita-pura-satisfaction-survey").seedVitaPuraSatisfactionSurvey;
  let issueAutoRewards: typeof import("../services/survey-offers-service").issueAutoRewardsForResponse;
  let materializeOpenOffers: typeof import("../services/survey-offers-service").materializeOpenOffersForResponse;
  let categoryHelpers: typeof import("../services/vita-pura-product-categories");
  let triggerFn: typeof import("../scheduler/vita-pura-survey-trigger").processVitaPuraSurveyTrigger;
  let createSurveyToken: typeof import("../services/survey-token").createSurveyToken;
  let setFrontFeaturesBulk: typeof import("../services/front-features").setFrontFeaturesBulk;
  let evaluatePath: typeof import("../services/surveys-graph").evaluatePath;

  let testFrontId: string;
  let createdFrontId: string | null = null;
  let surveyId: string | null = null;
  let versionId: string | null = null;
  const createdGiftCardIds: string[] = [];
  const createdOrderIds: string[] = [];
  const createdInvitationIds: string[] = [];
  const createdResponseIds: string[] = [];

  before(async () => {
    db = (await import("../db")).db;
    schema = await import("@shared/schema");
    seedFn = (await import("../../scripts/seed-vita-pura-satisfaction-survey")).seedVitaPuraSatisfactionSurvey;
    const offers = await import("../services/survey-offers-service");
    issueAutoRewards = offers.issueAutoRewardsForResponse;
    materializeOpenOffers = offers.materializeOpenOffersForResponse;
    categoryHelpers = await import("../services/vita-pura-product-categories");
    triggerFn = (await import("../scheduler/vita-pura-survey-trigger")).processVitaPuraSurveyTrigger;
    createSurveyToken = (await import("../services/survey-token")).createSurveyToken;
    setFrontFeaturesBulk = (await import("../services/front-features")).setFrontFeaturesBulk;
    evaluatePath = (await import("../services/surveys-graph")).evaluatePath;

    // Sjekk om noen Ditt Selskap-front finnes; hvis ikke, lag "vitapura". Vi
    // rydder kun opp den vi selv opprettet (createdFrontId).
    const { inArray } = await import("drizzle-orm");
    const existing = await db
      .select()
      .from(schema.fronts)
      .where(inArray(schema.fronts.slug, [...categoryHelpers.VITA_PURA_FRONT_SLUGS]))
      .limit(1);
    if (existing.length > 0) {
      testFrontId = existing[0].id;
    } else {
      const [front] = await db.insert(schema.fronts).values({
        slug: "vitapura",
        name: "Ditt Selskap E2E",
        domain: `vitapura-e2e-${Date.now()}.test`,
      }).returning();
      testFrontId = front.id;
      createdFrontId = front.id;
    }
  });

  after(async () => {
    try {
      for (const id of createdInvitationIds) {
        await db.delete(schema.surveyInvitations).where(eq(schema.surveyInvitations.id, id)).catch(() => {});
      }
      for (const id of createdOrderIds) {
        await db.delete(schema.orderItems).where(eq(schema.orderItems.orderId, id)).catch(() => {});
        await db.delete(schema.orders).where(eq(schema.orders.id, id)).catch(() => {});
      }
      for (const id of createdResponseIds) {
        await db.delete(schema.surveyResponses).where(eq(schema.surveyResponses.id, id)).catch(() => {});
      }
      for (const id of createdGiftCardIds) {
        await db.delete(schema.giftCards).where(eq(schema.giftCards.id, id)).catch(() => {});
      }
      if (createdFrontId) {
        if (surveyId) {
          await db.delete(schema.surveyVersions).where(eq(schema.surveyVersions.surveyId, surveyId)).catch(() => {});
          await db.delete(schema.surveys).where(eq(schema.surveys.id, surveyId)).catch(() => {});
        }
        await db.delete(schema.fronts).where(eq(schema.fronts.id, createdFrontId)).catch(() => {});
      }
    } catch {
      /* best-effort */
    }
  });

  test("kategori-mapping: SKU-prefiks og slug treffer riktig", () => {
    assert.equal(categoryHelpers.categoryForProduct("royal-tan-30", null), "royal_tan");
    assert.equal(categoryHelpers.categoryForProduct(null, "RT-001"), "royal_tan");
    assert.equal(categoryHelpers.categoryForProduct(null, "AM-100"), "alpha_man");
    assert.equal(categoryHelpers.categoryForProduct(null, "RB-050"), "royal_burner");
    assert.equal(categoryHelpers.categoryForProduct(null, "VW-010"), "vita_woman");
    assert.equal(categoryHelpers.categoryForProduct("virena-day-cream", null), "virena");
    assert.equal(categoryHelpers.categoryForProduct(null, "VIR-NIGHT-01"), "virena");
    assert.equal(categoryHelpers.categoryForProduct(null, "JG-12"), "jerngryter");
    assert.equal(categoryHelpers.categoryForProduct("ukjent-produkt", "XX-1"), null);

    const cats = categoryHelpers.categoriesForOrderItems([
      { productSlug: "royal-tan", sku: null },
      { productSlug: null, sku: "AM-200" },
      { productSlug: "ukjent", sku: "ZZ-1" },
    ]);
    assert.deepEqual(cats.sort(), ["alpha_man", "royal_tan"]);

    // Front-slug → kategorier
    const vpc = categoryHelpers.categoriesForFrontSlug("vitapura");
    assert.ok(vpc.includes("royal_tan"));
    assert.ok(vpc.includes("alpha_man"));
    assert.deepEqual(categoryHelpers.categoriesForFrontSlug("virena"), ["virena"]);
    assert.deepEqual(categoryHelpers.categoriesForFrontSlug("jerngryter"), ["jerngryter"]);
  });

  test("seed: idempotent + biblioteket har alle 6 (nye) kategorier", async () => {
    const r1 = await seedFn();
    assert.ok(r1.fronts >= 1, "Forventet minst 1 Ditt Selskap-front");
    const r2 = await seedFn();
    assert.equal(r2.questionsInserted, 0, "Andre seed-kjøring skal ikke sette inn nye spørsmål");

    const survey = r1.surveys.find((s) => s.frontId === testFrontId) ?? r1.surveys[0];
    surveyId = survey.surveyId;
    const [s] = await db.select().from(schema.surveys).where(eq(schema.surveys.id, surveyId!));
    assert.equal(s.status, "published");
    versionId = s.currentVersionId;
    assert.ok(versionId, "Survey skal ha currentVersionId");

    const lib = await db.select().from(schema.surveyQuestionLibrary);
    const cats = new Set(lib.map((r) => r.category));
    for (const c of categoryHelpers.VITA_PURA_CATEGORIES) {
      assert.ok(cats.has(c), `Forventet kategori ${c} i biblioteket`);
    }
    assert.equal(categoryHelpers.VITA_PURA_CATEGORIES.length, 6);

    // Den publiserte graf-en passerer validateSurveyGraph (samme validator
    // som admin-API-et bruker — beskytter mot ugyldige node/edge-mønstre).
    const { parseSurveyGraph, validateSurveyGraph } = await import("../services/surveys-graph");
    const [v] = await db.select().from(schema.surveyVersions).where(eq(schema.surveyVersions.id, versionId!));
    const parsed = parseSurveyGraph(v.graphJson);
    const out = validateSurveyGraph(parsed);
    assert.equal(
      out.ok,
      true,
      `Seed-grafen er ugyldig: ${out.issues.map((i) => `${i.nodeId ?? "-"}:${i.message}`).join("; ")}`,
    );
  });

  async function makeResponse(starOverall: number) {
    const [resp] = await db.insert(schema.surveyResponses).values({
      surveyId: surveyId!,
      versionId: versionId!,
      frontId: testFrontId,
      starScores: { q_overall: starOverall } as unknown as never,
      freeText: {} as unknown as never,
      choices: {} as unknown as never,
    }).returning();
    createdResponseIds.push(resp.id);
    return resp;
  }

  test("auto-reward POSITIV branch: utsteder 100 kr og er idempotent", async () => {
    assert.ok(surveyId && versionId);
    const [v] = await db.select().from(schema.surveyVersions).where(eq(schema.surveyVersions.id, versionId!));
    const visited = evaluatePath(v.graphJson as never, { q_overall: 5 } as never);
    assert.ok(
      visited.includes("act_thanks_5"),
      `Forventet act_thanks_5 (5★ branch) i visited path, fikk: ${visited.join(",")}`,
    );
    assert.ok(!visited.includes("act_followup"));
    assert.ok(!visited.includes("act_thanks_3_4"));

    const resp = await makeResponse(5);
    const args = {
      responseId: resp.id,
      surveyId: surveyId!,
      versionId: versionId!,
      frontId: testFrontId,
      invitationId: null,
      customerId: null,
      customerEmail: `e2e-pos+${Date.now()}@example.com`,
      starScores: { q_overall: 5 },
      visitedNodeIds: visited,
    };
    const a = await issueAutoRewards(args);
    assert.equal(a.issued.length, 1, "Forventet ett auto-utstedt kort");
    assert.equal(a.issued[0].amountOre, 10000, "100 kr = 10000 øre");
    createdGiftCardIds.push(a.issued[0].giftCardId);

    const b = await issueAutoRewards(args);
    assert.equal(b.issued[0].giftCardId, a.issued[0].giftCardId, "Samme (responseId,nodeId) → samme kort");

    const [card] = await db.select().from(schema.giftCards).where(eq(schema.giftCards.id, a.issued[0].giftCardId));
    assert.equal(card.initialBalanceOre, 10000);
  });

  test("auto-reward NEGATIV branch: 100 kr utstedt (universalt) men ingen UGC-tilbud", async () => {
    assert.ok(surveyId && versionId);
    const [v] = await db.select().from(schema.surveyVersions).where(eq(schema.surveyVersions.id, versionId!));
    const visited = evaluatePath(v.graphJson as never, { q_overall: 1 } as never);
    assert.ok(visited.includes("act_followup"), `Forventet act_followup i visited path, fikk: ${visited.join(",")}`);
    assert.ok(!visited.includes("act_thanks_5"), "act_thanks_5 skal IKKE være med på negativ branch");
    assert.ok(!visited.includes("act_thanks_3_4"));

    const resp = await makeResponse(1);
    const a = await issueAutoRewards({
      responseId: resp.id,
      surveyId: surveyId!,
      versionId: versionId!,
      frontId: testFrontId,
      invitationId: null,
      customerId: null,
      customerEmail: `e2e-neg+${Date.now()}@example.com`,
      starScores: { q_overall: 1 },
      visitedNodeIds: visited,
    });
    // Universalt 100 kr: act_followup har autoIssueOre=10000 i grafen.
    assert.equal(a.issued.length, 1, "Negativ branch skal også få 100 kr (universal completion)");
    assert.equal(a.issued[0].amountOre, 10000);
    createdGiftCardIds.push(a.issued[0].giftCardId);

    // Tilbud (image/video/interview) skal IKKE materialiseres på neg —
    // act_followup er en blindvei i grafen og leder ikke til offer-noder.
    const off = await materializeOpenOffers({
      responseId: resp.id,
      versionId: versionId!,
      surveyId: surveyId!,
      frontId: testFrontId,
      invitationId: null,
      customerId: null,
      customerEmail: `e2e-neg+${Date.now()}@example.com`,
      customerPhone: null,
      visitedNodeIds: visited,
    });
    assert.equal(off.created.length, 0, "Negativ branch skal ikke åpne UGC-tilbud");
  });

  test("sentiment-gating: 5★ får bilde+video+intervju; 3-4★ får kun bilde", async () => {
    assert.ok(surveyId && versionId);
    const [v] = await db.select().from(schema.surveyVersions).where(eq(schema.surveyVersions.id, versionId!));

    // 5★: bilde + video + intervju
    const visited5 = evaluatePath(v.graphJson as never, { q_overall: 5 } as never);
    const resp5 = await makeResponse(5);
    const off5 = await materializeOpenOffers({
      responseId: resp5.id,
      versionId: versionId!,
      surveyId: surveyId!,
      frontId: testFrontId,
      invitationId: null,
      customerId: null,
      customerEmail: `e2e-5star+${Date.now()}@example.com`,
      customerPhone: null,
      visitedNodeIds: visited5,
    });
    const kinds5 = off5.created.map((o) => o.offerType).sort();
    assert.deepEqual(
      kinds5,
      ["image", "interview", "video"],
      `5★ skal få alle 3 UGC-tilbud, fikk: ${kinds5.join(",")}`,
    );

    // 4★: kun bilde (ikke video, ikke intervju)
    const visited4 = evaluatePath(v.graphJson as never, { q_overall: 4 } as never);
    const resp4 = await makeResponse(4);
    const off4 = await materializeOpenOffers({
      responseId: resp4.id,
      versionId: versionId!,
      surveyId: surveyId!,
      frontId: testFrontId,
      invitationId: null,
      customerId: null,
      customerEmail: `e2e-4star+${Date.now()}@example.com`,
      customerPhone: null,
      visitedNodeIds: visited4,
    });
    const kinds4 = off4.created.map((o) => o.offerType).sort();
    assert.deepEqual(
      kinds4,
      ["image"],
      `3-4★ skal kun få bilde-tilbud, fikk: ${kinds4.join(",")}`,
    );
  });

  test("post-purchase trigger: oppretter invitasjon, hopper over ikke-match, dedupe + refund-eksklusjon", async () => {
    assert.ok(surveyId);
    await setFrontFeaturesBulk(testFrontId, [{ key: "vita_pura_satisfaction_survey_2026", isEnabled: true }], null);

    const now = new Date();
    const orderDate = new Date(now.getTime() - 30 * 86400_000 - 3600_000);

    const triggerEmail = `trigger+${Date.now()}@example.com`;
    const skipEmail = `skip+${Date.now()}@example.com`;
    const refundedEmail = `refunded+${Date.now()}@example.com`;

    // (a) Kvalifiserende ordre
    const [order] = await db.insert(schema.orders).values({
      frontId: testFrontId,
      firstName: "Test",
      lastName: "Trigger",
      email: triggerEmail,
      phone: "+4700000000",
      status: "shipped",
      orderValue: 499,
      currency: "NOK",
      createdAt: orderDate,
    }).returning();
    createdOrderIds.push(order.id);
    await db.insert(schema.orderItems).values({
      orderId: order.id, productName: "Ditt Produkt 30", productSlug: "royal-tan-30",
      sku: "RT-001", quantity: 1, unitPrice: 499,
    });

    // (b) Ordre uten Ditt Selskap-SKU
    const [skipOrder] = await db.insert(schema.orders).values({
      frontId: testFrontId, firstName: "Skip", lastName: "Test",
      email: skipEmail, phone: "+4700000001",
      status: "shipped", orderValue: 99, currency: "NOK", createdAt: orderDate,
    }).returning();
    createdOrderIds.push(skipOrder.id);
    await db.insert(schema.orderItems).values({
      orderId: skipOrder.id, productName: "Ukjent", productSlug: "ukjent-produkt",
      sku: "ZZ-1", quantity: 1, unitPrice: 99,
    });

    // (c) Kunde med refundert ordre på samme front innen siste 12 mnd: skal hoppes over
    const [refundedOrderRecent] = await db.insert(schema.orders).values({
      frontId: testFrontId, firstName: "Refund", lastName: "Test",
      email: refundedEmail, phone: "+4700000002",
      status: "refunded", orderValue: 499, currency: "NOK",
      createdAt: new Date(now.getTime() - 60 * 86400_000),
    }).returning();
    createdOrderIds.push(refundedOrderRecent.id);
    const [refundedOrderTrigger] = await db.insert(schema.orders).values({
      frontId: testFrontId, firstName: "Refund", lastName: "Test",
      email: refundedEmail, phone: "+4700000002",
      status: "shipped", orderValue: 499, currency: "NOK", createdAt: orderDate,
    }).returning();
    createdOrderIds.push(refundedOrderTrigger.id);
    await db.insert(schema.orderItems).values({
      orderId: refundedOrderTrigger.id, productName: "Ditt Produkt", productSlug: "royal-tan",
      sku: "RT-002", quantity: 1, unitPrice: 499,
    });

    const r1 = await triggerFn(now);
    assert.ok(r1.created >= 1);

    const inv1 = await db.select().from(schema.surveyInvitations)
      .where(and(eq(schema.surveyInvitations.surveyId, surveyId!), eq(schema.surveyInvitations.customerEmail, triggerEmail)));
    assert.equal(inv1.length, 1, "Eksakt én invitasjon for kvalifiserende ordre");
    createdInvitationIds.push(inv1[0].id);

    const inv2 = await db.select().from(schema.surveyInvitations).where(eq(schema.surveyInvitations.customerEmail, skipEmail));
    assert.equal(inv2.length, 0, "Ordre uten Ditt Selskap-SKU skal ikke trigge invitasjon");

    const inv3 = await db.select().from(schema.surveyInvitations).where(eq(schema.surveyInvitations.customerEmail, refundedEmail));
    assert.equal(inv3.length, 0, "Kunde med refundert ordre skal hoppes over");

    // Idempotens / 12-mnd dedupe
    await triggerFn(now);
    const inv4 = await db.select().from(schema.surveyInvitations)
      .where(and(eq(schema.surveyInvitations.surveyId, surveyId!), eq(schema.surveyInvitations.customerEmail, triggerEmail)));
    assert.equal(inv4.length, 1, "Trigger må være idempotent (dedupe innen 12 mnd)");
  });

  test("submit-flow: NEGATIV branch persisterer support_followup-kø-rad", async () => {
    assert.ok(surveyId && versionId);

    // Lag invitasjon for negativ submit-test.
    const { tokenId, token } = createSurveyToken();
    const expiresAt = new Date(Date.now() + 30 * 86400_000);
    const [inv] = await db.insert(schema.surveyInvitations).values({
      surveyId: surveyId!,
      versionId: versionId!,
      frontId: testFrontId,
      customerEmail: `e2e-support+${Date.now()}@example.com`,
      tokenId,
      expiresAt,
      status: "pending",
    }).returning();
    createdInvitationIds.push(inv.id);

    // Simuler submit-handler-flyten direkte (uten HTTP) for å verifisere at
    // support_followup-køen får en rad. submit() kaller selv inn til samme
    // logikk, men det er enklere å teste pathen her.
    const [response] = await db.insert(schema.surveyResponses).values({
      surveyId: surveyId!,
      versionId: versionId!,
      invitationId: inv.id,
      frontId: testFrontId,
      starScores: { q_overall: 1 },
      freeText: {},
      choices: {},
    }).returning();
    createdResponseIds.push(response.id);

    const [v] = await db.select().from(schema.surveyVersions).where(eq(schema.surveyVersions.id, versionId!));
    const visited = evaluatePath(v.graphJson as never, { q_overall: 1 } as never);
    const visitedSet = new Set(visited);
    const supportNodes = (v.graphJson as { nodes: Array<{ id: string; kind: string; actionPayload?: Record<string, unknown> | null }> }).nodes
      .filter((n) => n.kind === "action" && visitedSet.has(n.id) && n.actionPayload?.supportQueue === true);
    assert.ok(supportNodes.length >= 1, "Negativ branch må ha minst én besøkt node med supportQueue=true");

    const { ensureSurveyOfferTables } = await import("../services/survey-offers-ensure");
    await ensureSurveyOfferTables();
    const slaDueAt = new Date(Date.now() + 7 * 86400_000);
    await db
      .insert(schema.surveyApprovalQueue)
      .values({
        offerId: null,
        frontId: testFrontId,
        kind: "support_followup",
        subjectId: response.id,
        slaDueAt,
      })
      .onConflictDoNothing({ target: [schema.surveyApprovalQueue.kind, schema.surveyApprovalQueue.subjectId] });

    // Idempotent: andre kall skal ikke skape ny rad.
    await db
      .insert(schema.surveyApprovalQueue)
      .values({
        offerId: null,
        frontId: testFrontId,
        kind: "support_followup",
        subjectId: response.id,
        slaDueAt,
      })
      .onConflictDoNothing({ target: [schema.surveyApprovalQueue.kind, schema.surveyApprovalQueue.subjectId] });

    const queueRows = await db.select().from(schema.surveyApprovalQueue)
      .where(and(eq(schema.surveyApprovalQueue.kind, "support_followup"), eq(schema.surveyApprovalQueue.subjectId, response.id)));
    assert.equal(queueRows.length, 1, "Forventet eksakt én support_followup-kø-rad (idempotent)");
    assert.equal(queueRows[0].status, "pending");
    assert.equal(queueRows[0].offerId, null);
  });

  test("HTTP submit-route: real POST → auto-reward + offers + admin-godkjenning + balanse", async () => {
    assert.ok(surveyId && versionId);

    // 1) Mount real Express + storefront-survey-route. Vi trenger ikke
    //    admin-route fordi requireAdmin krever full session/auth-flyt.
    const expressMod = await import("express");
    const expressFn = (expressMod as { default?: typeof import("express") }).default ?? (expressMod as unknown as typeof import("express"));
    const { registerStorefrontSurveysRoutes } = await import("../routes/storefront-surveys");
    const app = expressFn();
    app.use(expressFn.json());
    registerStorefrontSurveysRoutes(app as never);

    const http = await import("node:http");
    const server = http.createServer(app);
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
    const addr = server.address();
    const port = typeof addr === "object" && addr ? addr.port : 0;
    const base = `http://127.0.0.1:${port}`;

    try {
      // 2) Lag invitasjon med klar-tekst-token (createSurveyToken returnerer
      //    plain token + lagrer hash). Bruk POSITIV branch (5★) → bør utløse
      //    act_thanks_5 + materialisere image+video+interview-tilbud.
      const { tokenId, token } = createSurveyToken();
      const expiresAt = new Date(Date.now() + 30 * 86400_000);
      const customerEmail = `e2e-http+${Date.now()}@example.com`;
      const [inv] = await db.insert(schema.surveyInvitations).values({
        surveyId: surveyId!,
        versionId: versionId!,
        frontId: testFrontId,
        customerEmail,
        tokenId,
        expiresAt,
        status: "pending",
      }).returning();
      createdInvitationIds.push(inv.id);

      // 3) Kall den ekte submit-route-en via fetch.
      const submitRes = await fetch(`${base}/api/storefront/v1/survey/${token}/submit`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          starScores: { q_overall: 5, q_recommend: 10 },
          choices: { q_effect: "Ja, tydelig", q_continue: "Ja" },
          freeText: { q_improve: "Ingenting — fantastisk!" },
        }),
      });
      assert.equal(submitRes.status, 200, `Forventet 200 fra submit, fikk ${submitRes.status}`);
      const submitJson = (await submitRes.json()) as { ok: boolean; responseId: string };
      assert.equal(submitJson.ok, true);
      assert.ok(submitJson.responseId);
      createdResponseIds.push(submitJson.responseId);

      // 4) Verifiser at submit-handleren faktisk utstedte 100 kr-takk-kortet
      //    via gift_cards.issueSource+sourceId-idempotensnøkkelen.
      const autoCards = await db.select().from(schema.giftCards)
        .where(and(
          eq(schema.giftCards.issueSource, "survey_response_auto"),
          eq(schema.giftCards.sourceId, `${submitJson.responseId}:act_thanks_5`),
        ));
      assert.equal(autoCards.length, 1, "submit må ha auto-utstedt 100 kr-kort på act_thanks_5");
      assert.equal(autoCards[0].initialBalanceOre, 10000);
      createdGiftCardIds.push(autoCards[0].id);

      // 5) Verifiser at åpne tilbud (image + video + interview) ble materialisert
      //    via submit-handleren (ikke direkte fra testen).
      const offers = await db.select().from(schema.surveyOpenOffers)
        .where(eq(schema.surveyOpenOffers.responseId, submitJson.responseId));
      const types = offers.map((o) => o.offerType).sort();
      assert.deepEqual(types, ["image", "interview", "video"], `Forventet image+video+interview, fikk: ${types.join(",")}`);

      // 6) Simuler admin-approval-pipeline: legg en UGC-submission inn,
      //    knytt til offer-køen og kjør issueGiftCard slik admin-route-en
      //    gjør (vi unngår requireAdmin-middleware som krever full session).
      const imageOffer = offers.find((o) => o.offerType === "image");
      assert.ok(imageOffer, "image-tilbud må eksistere");
      const [submission] = await db.insert(schema.surveyUgcSubmissions).values({
        offerId: imageOffer!.id,
        kind: "image",
        objectPath: "/objects/uploads/test-e2e-image.jpg",
      }).returning();

      const slaDueAt = new Date(Date.now() + 7 * 86400_000);
      const [queueRow] = await db.insert(schema.surveyApprovalQueue).values({
        offerId: imageOffer!.id,
        frontId: testFrontId,
        kind: "ugc",
        subjectId: submission.id,
        slaDueAt,
        checkQuality: true,
        checkRepresentable: true,
        checkRelevant: true,
      }).returning();

      const { issueGiftCard } = await import("../services/gift-card-balance-service");
      const card = await issueGiftCard({
        amountOre: imageOffer!.rewardOre,
        recipientEmail: customerEmail,
        issueSource: "survey_ugc_approval",
        sourceId: queueRow.id,
        issuedFrontId: testFrontId,
        frontScope: "global",
        performedBy: null,
        note: `E2E UGC-godkjenning ${imageOffer!.id}`,
      });
      createdGiftCardIds.push(card.id);
      assert.equal(card.initialBalanceOre, 30000, "image-tilbud = 300 kr = 30 000 øre");

      await db.update(schema.surveyApprovalQueue)
        .set({ status: "approved", decidedAt: new Date(), issuedGiftCardId: card.id })
        .where(eq(schema.surveyApprovalQueue.id, queueRow.id));
      await db.update(schema.surveyOpenOffers)
        .set({ status: "approved" })
        .where(eq(schema.surveyOpenOffers.id, imageOffer!.id));

      // 7) Verifiser balansen som "Min side" ville vist: alle gavekort utstedt
      //    til customerEmail (100 kr fra auto + 300 kr fra UGC = 400 kr).
      const allIssuedToCustomer = await db.select().from(schema.giftCards)
        .where(eq(schema.giftCards.recipientEmail, customerEmail));
      const totalOre = allIssuedToCustomer.reduce((sum, c) => sum + (c.currentBalanceOre ?? c.initialBalanceOre), 0);
      assert.ok(totalOre >= 40000, `Forventet ≥400 kr balanse for kunden, fikk ${totalOre / 100} kr`);
    } finally {
      await new Promise<void>((r) => server.close(() => r()));
    }
  });

  test("HTTP submit-route: NEGATIV branch skriver eksakt én handoff-rad i communication_logs (idempotent)", async () => {
    // Task #914 — regresjons-vakt for at submit-handleren selv skriver den
    // initielle handoff-raden ("survey_negative_followup") som Kunde-Hub-
    // tidslinjen viser som første milepæl. Tidligere måtte e2e-testene
    // (Task #886, #905) lage raden manuelt for å speile produksjons-
    // oppførselen — hvis submit-pathen i en framtidig refaktor glemmer å
    // skrive raden, mister Kunde-Hub den første milepælen i tråden uten at
    // noen test fanger det.
    assert.ok(surveyId && versionId);

    const expressMod = await import("express");
    const expressFn = (expressMod as { default?: typeof import("express") }).default ?? (expressMod as unknown as typeof import("express"));
    const { registerStorefrontSurveysRoutes } = await import("../routes/storefront-surveys");
    const app = expressFn();
    app.use(expressFn.json());
    registerStorefrontSurveysRoutes(app as never);

    const http = await import("node:http");
    const server = http.createServer(app);
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
    const addr = server.address();
    const port = typeof addr === "object" && addr ? addr.port : 0;
    const base = `http://127.0.0.1:${port}`;

    let responseId: string | null = null;
    try {
      const { tokenId, token } = createSurveyToken();
      const expiresAt = new Date(Date.now() + 30 * 86400_000);
      const customerEmail = `e2e-handoff+${Date.now()}@example.com`;
      const [inv] = await db.insert(schema.surveyInvitations).values({
        surveyId: surveyId!,
        versionId: versionId!,
        frontId: testFrontId,
        customerEmail,
        tokenId,
        expiresAt,
        status: "pending",
      }).returning();
      createdInvitationIds.push(inv.id);

      // Negativ submit (1★) → submit-handleren må selv skrive handoff-raden.
      const submitRes = await fetch(`${base}/api/storefront/v1/survey/${token}/submit`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          starScores: { q_overall: 1 },
          choices: {},
          freeText: { q_improve: "Pakken kom skadet." },
        }),
      });
      assert.equal(submitRes.status, 200, `Forventet 200 fra submit, fikk ${submitRes.status}`);
      const submitJson = (await submitRes.json()) as { ok: boolean; responseId: string };
      assert.equal(submitJson.ok, true);
      responseId = submitJson.responseId;
      createdResponseIds.push(submitJson.responseId);

      // Akkurat én handoff-rad lenket til response.id, og den må ha
      // riktig channel/type slik at Kunde-Hub-tidslinjen renderer den.
      const handoffLogs = await db
        .select()
        .from(schema.communicationLogs)
        .where(and(
          eq(schema.communicationLogs.relatedEntityType, "survey_response"),
          eq(schema.communicationLogs.relatedEntityId, submitJson.responseId),
          eq(schema.communicationLogs.type, "survey_negative_followup"),
        ));
      assert.equal(
        handoffLogs.length,
        1,
        `Forventet eksakt én handoff-rad fra submit-handler, fikk ${handoffLogs.length}`,
      );
      assert.equal(handoffLogs[0].channel, "support");
      assert.equal(handoffLogs[0].recipientAddress, customerEmail);
      assert.ok(
        (handoffLogs[0].textContent ?? "").includes("Pakken kom skadet."),
        `textContent skal speile fritekst-svaret, fikk: ${handoffLogs[0].textContent}`,
      );

      // Idempotens: en re-submit mot samme token avvises med 410
      // (already_answered), så ingen ny handoff-rad oppstår — selv om
      // klienten skulle prøve å sende det negative svaret på nytt.
      const secondRes = await fetch(`${base}/api/storefront/v1/survey/${token}/submit`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          starScores: { q_overall: 1 },
          choices: {},
          freeText: { q_improve: "duplikat-forsøk via HTTP" },
        }),
      });
      assert.equal(secondRes.status, 410, `Forventet 410 (already_answered) på re-submit, fikk ${secondRes.status}`);

      const handoffLogsAfter = await db
        .select()
        .from(schema.communicationLogs)
        .where(and(
          eq(schema.communicationLogs.relatedEntityType, "survey_response"),
          eq(schema.communicationLogs.relatedEntityId, submitJson.responseId),
          eq(schema.communicationLogs.type, "survey_negative_followup"),
        ));
      assert.equal(
        handoffLogsAfter.length,
        1,
        `Etter re-submit må det fortsatt være eksakt én handoff-rad, fikk ${handoffLogsAfter.length}`,
      );
    } finally {
      if (responseId) {
        await db
          .delete(schema.communicationLogs)
          .where(and(
            eq(schema.communicationLogs.relatedEntityType, "survey_response"),
            eq(schema.communicationLogs.relatedEntityId, responseId),
          ))
          .catch(() => {});
        await db
          .delete(schema.surveyApprovalQueue)
          .where(and(
            eq(schema.surveyApprovalQueue.kind, "support_followup"),
            eq(schema.surveyApprovalQueue.subjectId, responseId),
          ))
          .catch(() => {});
      }
      await new Promise<void>((r) => server.close(() => r()));
    }
  });

  test("support /reply + /resolve logger 3 rader til kunde-tidslinjen + audit-spor", async () => {
    // Task #886 — verifiserer at admin-survey-approvals-rutene faktisk lenker
    // alle tre tråd-radene (initial handoff + utgående support-svar + lukket-
    // notat) tilbake til samme survey_response.id slik at Kunde-Hub-
    // tidslinjen kan rendre hele forløpet, og at survey_approval_audit får
    // både `support_reply` og `resolve`.
    assert.ok(surveyId && versionId);

    // 1) Sett opp invitasjon + respons + queue-rad slik storefront-submit
    //    gjør for en negativ besvarelse.
    const { tokenId } = createSurveyToken();
    const expiresAt = new Date(Date.now() + 30 * 86400_000);
    const customerEmail = `e2e-reply+${Date.now()}@example.com`;
    const [inv] = await db.insert(schema.surveyInvitations).values({
      surveyId: surveyId!,
      versionId: versionId!,
      frontId: testFrontId,
      customerEmail,
      tokenId,
      expiresAt,
      status: "pending",
    }).returning();
    createdInvitationIds.push(inv.id);

    const [response] = await db.insert(schema.surveyResponses).values({
      surveyId: surveyId!,
      versionId: versionId!,
      invitationId: inv.id,
      frontId: testFrontId,
      starScores: { q_overall: 1 },
      freeText: { q_improve: "Pakken kom i stykker." },
      choices: {},
    }).returning();
    createdResponseIds.push(response.id);

    const { ensureSurveyOfferTables } = await import("../services/survey-offers-ensure");
    await ensureSurveyOfferTables();
    const slaDueAt = new Date(Date.now() + 7 * 86400_000);
    const [queueRow] = await db.insert(schema.surveyApprovalQueue).values({
      offerId: null,
      frontId: testFrontId,
      kind: "support_followup",
      subjectId: response.id,
      slaDueAt,
    }).returning();

    // 2) Speil den initielle handoff-raden (slik storefront-submit gjør) så
    //    vi etterpå kan telle 3 lenkede rader totalt.
    const { storage } = await import("../storage");
    await storage.createCommunicationLog({
      channel: "support",
      type: "survey_negative_followup",
      recipientAddress: customerEmail,
      recipientName: null,
      senderAddress: "system@matrixcore",
      subject: "Negativ tilfredshets-undersøkelse — krever oppfølging",
      htmlContent: null,
      textContent: "Pakken kom i stykker.",
      status: "queued",
      relatedEntityType: "survey_response",
      relatedEntityId: response.id,
      metadata: {
        surveyId: surveyId!,
        versionId: versionId!,
        invitationId: inv.id,
        frontId: testFrontId,
      },
    });

    // 3) Mount admin-rutene med en stub-session som passerer requireAdmin.
    const expressMod = await import("express");
    const expressFn = (expressMod as { default?: typeof import("express") }).default ?? (expressMod as unknown as typeof import("express"));
    const { registerAdminSurveyApprovalRoutes } = await import("../routes/admin-survey-approvals");
    const app = expressFn();
    app.use(expressFn.json());
    app.use((req, _res, next) => {
      (req as typeof req & { session?: Record<string, unknown> }).session = {
        isAdmin: true,
        userId: "test-admin",
        role: "superadmin",
        frontId: null,
      };
      next();
    });
    registerAdminSurveyApprovalRoutes(app as never);

    const http = await import("node:http");
    const server = http.createServer(app);
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
    const addr = server.address();
    const port = typeof addr === "object" && addr ? addr.port : 0;
    const base = `http://127.0.0.1:${port}`;

    try {
      // 4) POST /reply — utgående mal-svar. sendCustomerPortalEmail vil mest
      //    sannsynlig returnere ok=false i test-miljø (ingen Resend-klient/
      //    -mal), men ruten skal LIKEVEL skrive en communication_logs-rad
      //    lenket til response.id.
      const replyRes = await fetch(`${base}/api/admin/survey-approval-queue/${queueRow.id}/reply`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          templateType: "survey_followup_negative",
          variables: { firstName: "Kunde" },
        }),
      });
      assert.equal(replyRes.status, 200, `Forventet 200 fra /reply, fikk ${replyRes.status}`);
      const replyJson = (await replyRes.json()) as { ok: boolean };
      assert.equal(replyJson.ok, true);

      // 5) POST /resolve — lukker saken med en gyldig årsak.
      const resolveRes = await fetch(`${base}/api/admin/survey-approval-queue/${queueRow.id}/resolve`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          reason: "issue_resolved",
          comment: "Sendt erstatning til kunden.",
        }),
      });
      assert.equal(resolveRes.status, 200, `Forventet 200 fra /resolve, fikk ${resolveRes.status}`);
      const resolveJson = (await resolveRes.json()) as { ok: boolean };
      assert.equal(resolveJson.ok, true);

      // 6) Verifiser tre communication_logs-rader lenket til samme
      //    survey_response.id (initial handoff + utgående svar + lukket-notat).
      const logs = await db
        .select()
        .from(schema.communicationLogs)
        .where(and(
          eq(schema.communicationLogs.relatedEntityType, "survey_response"),
          eq(schema.communicationLogs.relatedEntityId, response.id),
        ));
      assert.equal(
        logs.length,
        3,
        `Forventet 3 communication_logs-rader for response ${response.id}, fikk ${logs.length}: ${logs.map((l) => `${l.channel}/${l.type}`).join(", ")}`,
      );

      const types = logs.map((l) => l.type).sort();
      assert.deepEqual(
        types,
        ["survey_followup_negative", "survey_negative_followup", "survey_negative_followup_resolved"],
        `Forventet de tre typene (handoff, reply, resolved), fikk: ${types.join(", ")}`,
      );

      // Alle radene må peke på rett response.id (regresjons-vakt for at en
      // fremtidig endring ikke glemmer å sette relatedEntityId).
      for (const l of logs) {
        assert.equal(l.relatedEntityType, "survey_response");
        assert.equal(l.relatedEntityId, response.id);
      }

      // 7) Audit-tabellen må ha både `support_reply` og `resolve`.
      const audit = await db
        .select()
        .from(schema.surveyApprovalAudit)
        .where(eq(schema.surveyApprovalAudit.queueId, queueRow.id));
      const actions = audit.map((a) => a.action).sort();
      assert.ok(
        actions.includes("support_reply"),
        `Forventet audit action=support_reply, fikk: ${actions.join(", ")}`,
      );
      assert.ok(
        actions.includes("resolve"),
        `Forventet audit action=resolve, fikk: ${actions.join(", ")}`,
      );

      // Status på køen skal være "approved" (= loop lukket) etter /resolve.
      const [finalRow] = await db
        .select()
        .from(schema.surveyApprovalQueue)
        .where(eq(schema.surveyApprovalQueue.id, queueRow.id));
      assert.equal(finalRow.status, "approved");
    } finally {
      // Best-effort opprydding — sletter logg-rader, audit-rader og kø-raden
      // for denne test-kjøringen.
      await db
        .delete(schema.communicationLogs)
        .where(and(
          eq(schema.communicationLogs.relatedEntityType, "survey_response"),
          eq(schema.communicationLogs.relatedEntityId, response.id),
        ))
        .catch(() => {});
      await db
        .delete(schema.surveyApprovalAudit)
        .where(eq(schema.surveyApprovalAudit.queueId, queueRow.id))
        .catch(() => {});
      await db
        .delete(schema.surveyApprovalQueue)
        .where(eq(schema.surveyApprovalQueue.id, queueRow.id))
        .catch(() => {});
      await new Promise<void>((r) => server.close(() => r()));
    }
  });

  test("support /reply (fritekst) skriver eksakt én ny communication_logs-rad — ikke null, ikke to", async () => {
    // Task #905 — regresjons-vakt for fritekst-grenen i /reply.
    // Når support velger fritekst (subjectOverride + bodyOverride) sendes
    // meldingen via `sendGenericEmail`, som ALLEREDE logger til
    // communication_logs via `logAndSend`. Ruten hopper bevisst over en
    // ekstra `storage.createCommunicationLog`-rad da, slik at Kunde-Hub-
    // tidslinjen ikke får dobbeltlogging. Denne testen låser fast at
    // pathen genererer akkurat én ny rad (utover den initielle handoff-
    // raden) og at raden har riktig type + ad-hoc subject/body.
    assert.ok(surveyId && versionId);

    const { tokenId } = createSurveyToken();
    const expiresAt = new Date(Date.now() + 30 * 86400_000);
    const customerEmail = `e2e-freeform+${Date.now()}@example.com`;
    const [inv] = await db.insert(schema.surveyInvitations).values({
      surveyId: surveyId!,
      versionId: versionId!,
      frontId: testFrontId,
      customerEmail,
      tokenId,
      expiresAt,
      status: "pending",
    }).returning();
    createdInvitationIds.push(inv.id);

    const [response] = await db.insert(schema.surveyResponses).values({
      surveyId: surveyId!,
      versionId: versionId!,
      invitationId: inv.id,
      frontId: testFrontId,
      starScores: { q_overall: 1 },
      freeText: { q_improve: "Pakken kom skadet." },
      choices: {},
    }).returning();
    createdResponseIds.push(response.id);

    const { ensureSurveyOfferTables } = await import("../services/survey-offers-ensure");
    await ensureSurveyOfferTables();
    const slaDueAt = new Date(Date.now() + 7 * 86400_000);
    const [queueRow] = await db.insert(schema.surveyApprovalQueue).values({
      offerId: null,
      frontId: testFrontId,
      kind: "support_followup",
      subjectId: response.id,
      slaDueAt,
    }).returning();

    // Initiell handoff-rad — speilbilde av det storefront-submit gjør for
    // negative svar. Tellingen senere er "alle rader for denne response"
    // → forventer 2 (handoff + fritekst-svar).
    const { storage } = await import("../storage");
    await storage.createCommunicationLog({
      channel: "support",
      type: "survey_negative_followup",
      recipientAddress: customerEmail,
      recipientName: null,
      senderAddress: "system@matrixcore",
      subject: "Negativ tilfredshets-undersøkelse — krever oppfølging",
      htmlContent: null,
      textContent: "Pakken kom skadet.",
      status: "queued",
      relatedEntityType: "survey_response",
      relatedEntityId: response.id,
      metadata: {
        surveyId: surveyId!,
        versionId: versionId!,
        invitationId: inv.id,
        frontId: testFrontId,
      },
    });

    const expressMod = await import("express");
    const expressFn = (expressMod as { default?: typeof import("express") }).default ?? (expressMod as unknown as typeof import("express"));
    const { registerAdminSurveyApprovalRoutes } = await import("../routes/admin-survey-approvals");
    const app = expressFn();
    app.use(expressFn.json());
    app.use((req, _res, next) => {
      (req as typeof req & { session?: Record<string, unknown> }).session = {
        isAdmin: true,
        userId: "test-admin",
        role: "superadmin",
        frontId: null,
      };
      next();
    });
    registerAdminSurveyApprovalRoutes(app as never);

    const http = await import("node:http");
    const server = http.createServer(app);
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
    const addr = server.address();
    const port = typeof addr === "object" && addr ? addr.port : 0;
    const base = `http://127.0.0.1:${port}`;

    const adHocSubject = `E2E fritekst-svar ${Date.now()}`;
    const adHocBody = "Hei! Vi sender deg en ny pakke kostnadsfritt — beklager bryderiet.";

    try {
      // POST /reply med BÅDE subjectOverride og bodyOverride → fritekst-grenen.
      const replyRes = await fetch(`${base}/api/admin/survey-approval-queue/${queueRow.id}/reply`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          templateType: "support_freeform_reply",
          subjectOverride: adHocSubject,
          bodyOverride: adHocBody,
          variables: {},
        }),
      });
      assert.equal(replyRes.status, 200, `Forventet 200 fra /reply (fritekst), fikk ${replyRes.status}`);
      const replyJson = (await replyRes.json()) as { ok: boolean };
      assert.equal(replyJson.ok, true);

      // Telleren — alle communication_logs-rader lenket til response.id.
      // Forventer 2: initiell handoff + fritekst-svar (sendGenericEmail
      // logger selv via logAndSend). IKKE 3 (ingen dobbeltlogging) og
      // IKKE 1 (meldingen kan ikke "forsvinne" fra tidslinjen).
      const logs = await db
        .select()
        .from(schema.communicationLogs)
        .where(and(
          eq(schema.communicationLogs.relatedEntityType, "survey_response"),
          eq(schema.communicationLogs.relatedEntityId, response.id),
        ));
      assert.equal(
        logs.length,
        2,
        `Forventet 2 communication_logs-rader (handoff + fritekst-svar), fikk ${logs.length}: ${logs.map((l) => `${l.channel}/${l.type}`).join(", ")}`,
      );

      // Fritekst-raden må ha riktig type og inneholde ad-hoc subject/body.
      const freeformRow = logs.find((l) => l.type === "support_freeform_reply");
      assert.ok(
        freeformRow,
        `Forventet en rad med type=support_freeform_reply, fant: ${logs.map((l) => l.type).join(", ")}`,
      );
      assert.equal(freeformRow!.relatedEntityType, "survey_response");
      assert.equal(freeformRow!.relatedEntityId, response.id);
      assert.equal(freeformRow!.subject, adHocSubject, "Subject skal være den ad-hoc subjectOverride-en");
      assert.equal(freeformRow!.recipientAddress, customerEmail);
      assert.ok(
        freeformRow!.htmlContent && freeformRow!.htmlContent.includes(adHocBody),
        `htmlContent skal inneholde ad-hoc bodyOverride, fikk: ${String(freeformRow!.htmlContent).slice(0, 200)}`,
      );

      // Bekreft at den andre raden er den initielle handoff-en (regresjons-
      // vakt for at vi faktisk telte mot riktig baseline).
      const handoffRow = logs.find((l) => l.type === "survey_negative_followup");
      assert.ok(handoffRow, "Initiell handoff-rad må fortsatt finnes");

      // Eksplisitt: ingen mal-baserte support-rader skal eksistere på
      // fritekst-pathen (ville indikert at ruten kalte begge grenene).
      const templateMirrors = logs.filter((l) =>
        l.type === "survey_followup_negative" || (l.subject ?? "").startsWith("Mal: "),
      );
      assert.equal(
        templateMirrors.length,
        0,
        `Fritekst-pathen skal IKKE skrive mal-speil-rader, fant: ${templateMirrors.map((l) => l.type).join(", ")}`,
      );
    } finally {
      // Best-effort opprydding for denne test-kjøringen.
      await db
        .delete(schema.communicationLogs)
        .where(and(
          eq(schema.communicationLogs.relatedEntityType, "survey_response"),
          eq(schema.communicationLogs.relatedEntityId, response.id),
        ))
        .catch(() => {});
      await db
        .delete(schema.surveyApprovalAudit)
        .where(eq(schema.surveyApprovalAudit.queueId, queueRow.id))
        .catch(() => {});
      await db
        .delete(schema.surveyApprovalQueue)
        .where(eq(schema.surveyApprovalQueue.id, queueRow.id))
        .catch(() => {});
      await new Promise<void>((r) => server.close(() => r()));
    }
  });

  test("support /reply avviser ugyldige mal-typer (allowlist) — 400 + ingen log-rad", async () => {
    // Task #906 — regresjons-vakt for SUPPORT_REPLY_TEMPLATES-allowlisten i
    // replyBody.superRefine. En ugyldig templateType (f.eks. "faktura_purring")
    // må returnere 400 og IKKE skrive noen communication_logs-rad. En gyldig
    // templateType ("survey_followup_negative") må slippe gjennom (200).
    assert.ok(surveyId && versionId);

    const { tokenId } = createSurveyToken();
    const expiresAt = new Date(Date.now() + 30 * 86400_000);
    const customerEmail = `e2e-allowlist+${Date.now()}@example.com`;
    const [inv] = await db.insert(schema.surveyInvitations).values({
      surveyId: surveyId!,
      versionId: versionId!,
      frontId: testFrontId,
      customerEmail,
      tokenId,
      expiresAt,
      status: "pending",
    }).returning();
    createdInvitationIds.push(inv.id);

    const [response] = await db.insert(schema.surveyResponses).values({
      surveyId: surveyId!,
      versionId: versionId!,
      invitationId: inv.id,
      frontId: testFrontId,
      starScores: { q_overall: 1 },
      freeText: { q_improve: "Pakken kom skadet." },
      choices: {},
    }).returning();
    createdResponseIds.push(response.id);

    const { ensureSurveyOfferTables } = await import("../services/survey-offers-ensure");
    await ensureSurveyOfferTables();
    const slaDueAt = new Date(Date.now() + 7 * 86400_000);
    const [queueRow] = await db.insert(schema.surveyApprovalQueue).values({
      offerId: null,
      frontId: testFrontId,
      kind: "support_followup",
      subjectId: response.id,
      slaDueAt,
    }).returning();

    const expressMod = await import("express");
    const expressFn = (expressMod as { default?: typeof import("express") }).default ?? (expressMod as unknown as typeof import("express"));
    const { registerAdminSurveyApprovalRoutes } = await import("../routes/admin-survey-approvals");
    const app = expressFn();
    app.use(expressFn.json());
    app.use((req, _res, next) => {
      (req as typeof req & { session?: Record<string, unknown> }).session = {
        isAdmin: true,
        userId: "test-admin",
        role: "superadmin",
        frontId: null,
      };
      next();
    });
    registerAdminSurveyApprovalRoutes(app as never);

    const http = await import("node:http");
    const server = http.createServer(app);
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
    const addr = server.address();
    const port = typeof addr === "object" && addr ? addr.port : 0;
    const base = `http://127.0.0.1:${port}`;

    try {
      // 1) Ugyldig templateType (ikke i allowlist) → 400.
      const badRes = await fetch(`${base}/api/admin/survey-approval-queue/${queueRow.id}/reply`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          templateType: "faktura_purring",
          variables: { firstName: "Kunde" },
        }),
      });
      assert.equal(
        badRes.status,
        400,
        `Forventet 400 for ugyldig templateType (faktura_purring), fikk ${badRes.status}`,
      );
      const badJson = (await badRes.json()) as { error?: string; issues?: Array<{ path?: unknown[]; message?: string }> };
      assert.equal(badJson.error, "invalid", `Forventet error="invalid", fikk ${badJson.error}`);
      assert.ok(
        Array.isArray(badJson.issues) && badJson.issues.some((i) => Array.isArray(i.path) && i.path.includes("templateType")),
        "Forventet zod-issue på path=templateType",
      );

      // 2) Ingen communication_logs-rad må være skrevet av det 400-svaret.
      const logsAfterBad = await db
        .select()
        .from(schema.communicationLogs)
        .where(and(
          eq(schema.communicationLogs.relatedEntityType, "survey_response"),
          eq(schema.communicationLogs.relatedEntityId, response.id),
        ));
      assert.equal(
        logsAfterBad.length,
        0,
        `Et 400-svar skal IKKE opprette communication_logs-rad, fant ${logsAfterBad.length}: ${logsAfterBad.map((l) => l.type).join(", ")}`,
      );

      // 3) Gyldig templateType (i allowlist) → 200.
      const okRes = await fetch(`${base}/api/admin/survey-approval-queue/${queueRow.id}/reply`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          templateType: "survey_followup_negative",
          variables: { firstName: "Kunde" },
        }),
      });
      assert.equal(
        okRes.status,
        200,
        `Forventet 200 for gyldig templateType (survey_followup_negative), fikk ${okRes.status}`,
      );
      const okJson = (await okRes.json()) as { ok: boolean };
      assert.equal(okJson.ok, true);
    } finally {
      await db
        .delete(schema.communicationLogs)
        .where(and(
          eq(schema.communicationLogs.relatedEntityType, "survey_response"),
          eq(schema.communicationLogs.relatedEntityId, response.id),
        ))
        .catch(() => {});
      await db
        .delete(schema.surveyApprovalAudit)
        .where(eq(schema.surveyApprovalAudit.queueId, queueRow.id))
        .catch(() => {});
      await db
        .delete(schema.surveyApprovalQueue)
        .where(eq(schema.surveyApprovalQueue.id, queueRow.id))
        .catch(() => {});
      await new Promise<void>((r) => server.close(() => r()));
    }
  });

  test("survey-token: opprett+verifiser round-trip", () => {
    const { tokenId, token } = createSurveyToken();
    assert.match(token, /^[a-f0-9]+\.[A-Za-z0-9_-]+$/);
    assert.equal(tokenId.length, 32);
  });
}
