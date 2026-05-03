// Tester for Quiz-konverterings-trakten. Pure-helper-tester kjører
// uten DB; integrasjons-stiene (issueQuizOffer, markQuizOfferRedeemed,
// processQuizOfferReminders) kjører kun når DATABASE_URL er satt og
// rydder opp etter seg slik at suiten kan kjøre repeatedly.

import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { eq, inArray } from "drizzle-orm";
import { db } from "../db";
import {
  quizRecommendationOffers,
  discountCodes,
} from "@shared/schema";
import {
  issueQuizOffer,
  markQuizOfferRedeemed,
  processQuizOfferReminders,
  _resetResendCacheForTests,
} from "./quiz-funnel";

const HAS_DB = !!process.env.DATABASE_URL;
const SKIP = HAS_DB ? false : "DATABASE_URL ikke satt — hopper over";

const TEST_FRONT_ID = "front-quiz-funnel-test";
const RUN_ID = `${Date.now()}-${Math.floor(Math.random() * 1_000_000)}`;
let counter = 0;
function nextAnswerId(): string { return `qa-test-${RUN_ID}-${++counter}`; }

describe("quiz-funnel — service-tester", { skip: SKIP }, () => {
  const offerIds: string[] = [];
  const codeIds: string[] = [];

  before(() => {
    // Forsikre at Resend-cachen ikke er pre-populert fra en tidligere
    // test-modul; uten api-key vil sendOfferEmail returnere "skipped"
    // med error="resend_not_configured" — det er det vi vil teste.
    _resetResendCacheForTests();
    delete process.env.REPLIT_CONNECTORS_HOSTNAME;
  });

  after(async () => {
    if (offerIds.length > 0) {
      try { await db.delete(quizRecommendationOffers).where(inArray(quizRecommendationOffers.id, offerIds)); } catch { /* */ }
    }
    if (codeIds.length > 0) {
      try { await db.delete(discountCodes).where(inArray(discountCodes.id, codeIds)); } catch { /* */ }
    }
  });

  it("issueQuizOffer oppretter discount_code (maxUses=1, scope=all) + offer-rad", async () => {
    const result = await issueQuizOffer({
      frontId: TEST_FRONT_ID,
      answerId: nextAnswerId(),
      quizSlug: "skintype",
      productSlug: "royal-tan",
      customerEmail: null,
      marketingConsent: false,
      discount: { kind: "percent", value: 15, hours: 24, scope: "all" },
    });
    offerIds.push(result.offer.id);
    codeIds.push(result.offer.discountCodeId);

    assert.equal(result.offer.frontId, TEST_FRONT_ID);
    assert.equal(result.offer.discountKind, "percent");
    assert.equal(result.offer.discountValue, 15);
    assert.equal(result.offer.emailStatus, "skipped");
    assert.equal(result.offer.emailError, "no_recipient");
    assert.equal(result.emailStatus, "skipped");

    const [code] = await db
      .select()
      .from(discountCodes)
      .where(eq(discountCodes.id, result.offer.discountCodeId));
    assert.ok(code, "discount_code skulle vært skrevet");
    assert.equal(code.maxUses, 1, "én-skudds-kode");
    assert.equal(code.discountType, "percentage");
    assert.equal(code.discountValue, 15);
    assert.equal(code.frontId, TEST_FRONT_ID);
    assert.equal(code.isActive, true);
    assert.ok(code.expiresAt instanceof Date && code.expiresAt.getTime() > Date.now());
  });

  it("issueQuizOffer hopper over e-post når marketingConsent=false", async () => {
    const result = await issueQuizOffer({
      frontId: TEST_FRONT_ID,
      answerId: nextAnswerId(),
      quizSlug: "skintype",
      productSlug: "royal-tan",
      customerEmail: "kunde@example.test",
      marketingConsent: false,
      discount: { kind: "fixed_ore", value: 5000, hours: 4, scope: "all" },
    });
    offerIds.push(result.offer.id);
    codeIds.push(result.offer.discountCodeId);

    assert.equal(result.offer.marketingConsent, false);
    assert.equal(result.offer.emailStatus, "skipped");
    assert.equal(result.offer.emailError, "no_consent");
    assert.equal(result.offer.sentEmailAt, null);
  });

  it("issueQuizOffer faller tilbake til 'skipped'/'resend_not_configured' når Resend mangler", async () => {
    const result = await issueQuizOffer({
      frontId: TEST_FRONT_ID,
      answerId: nextAnswerId(),
      quizSlug: "skintype",
      productSlug: "royal-tan",
      customerEmail: "kunde2@example.test",
      marketingConsent: true,
      discount: { kind: "percent", value: 10, hours: 24, scope: "all" },
    });
    offerIds.push(result.offer.id);
    codeIds.push(result.offer.discountCodeId);

    assert.equal(result.offer.marketingConsent, true);
    assert.equal(result.offer.emailStatus, "skipped");
    assert.equal(result.offer.emailError, "resend_not_configured");
  });

  it("markQuizOfferRedeemed setter redeemedOrderId idempotent", async () => {
    const issued = await issueQuizOffer({
      frontId: TEST_FRONT_ID,
      answerId: nextAnswerId(),
      quizSlug: "skintype",
      productSlug: "royal-tan",
      customerEmail: null,
      marketingConsent: false,
      discount: { kind: "percent", value: 20, hours: 24, scope: "all" },
    });
    offerIds.push(issued.offer.id);
    codeIds.push(issued.offer.discountCodeId);

    await markQuizOfferRedeemed(issued.offer.discountCode, "order-test-001");
    const [first] = await db.select().from(quizRecommendationOffers).where(eq(quizRecommendationOffers.id, issued.offer.id));
    assert.equal(first.redeemedOrderId, "order-test-001");
    assert.ok(first.redeemedAt instanceof Date);

    // Andre gang: skal IKKE overskrive (WHERE ... AND redeemed_order_id IS NULL).
    await markQuizOfferRedeemed(issued.offer.discountCode, "order-test-002");
    const [second] = await db.select().from(quizRecommendationOffers).where(eq(quizRecommendationOffers.id, issued.offer.id));
    assert.equal(second.redeemedOrderId, "order-test-001", "skulle holdt fast på første ordre-id");
  });

  it("processQuizOfferReminders markerer som 'skipped'/'no_consent' uten samtykke", async () => {
    // Lag et tilbud som "utløper om 1 time" så reminder-spørringen
    // plukker det opp (vinduet er <2t igjen + ikke utløpt).
    const issued = await issueQuizOffer({
      frontId: TEST_FRONT_ID,
      answerId: nextAnswerId(),
      quizSlug: "skintype",
      productSlug: "royal-tan",
      customerEmail: "skip@example.test",
      marketingConsent: false,
      discount: { kind: "percent", value: 12, hours: 1, scope: "all" },
    });
    offerIds.push(issued.offer.id);
    codeIds.push(issued.offer.discountCodeId);

    const stats = await processQuizOfferReminders(new Date());
    assert.ok(stats.skipped >= 1, `forventet >=1 skipped, fikk ${JSON.stringify(stats)}`);

    const [row] = await db
      .select()
      .from(quizRecommendationOffers)
      .where(eq(quizRecommendationOffers.id, issued.offer.id));
    assert.ok(row.reminderSentAt instanceof Date, "reminder_sent_at skulle vært satt for idempotens");
    assert.equal(row.reminderEmailStatus, "skipped");
    assert.equal(row.reminderEmailError, "no_consent");

    // Andre kjøring: ingen flere oppdateringer på samme rad — vi kan
    // ikke garantere total-tellingen (andre rader fra parallelle tester
    // kan plukkes opp), men raden vår skal ikke endre seg.
    await processQuizOfferReminders(new Date());
    const [row2] = await db
      .select()
      .from(quizRecommendationOffers)
      .where(eq(quizRecommendationOffers.id, issued.offer.id));
    assert.equal(row2.reminderSentAt?.getTime(), row.reminderSentAt!.getTime());
  });
});
