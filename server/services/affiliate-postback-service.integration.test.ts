// Task #2123 — Integrasjons-tester for processPostback + evaluateFraud.
//
// verifyPostbackSignature er dekket av den rene helper-suiten i
// affiliate-postback-service.test.ts (ingen DB). Her dekker vi de
// pengevei-kritiske flowene som krever ekte DB-tilstand:
//
//   * processPostback — idempotens på (partnerId, externalConversionId),
//     korrekt commissionAmountOre, og status="flagged" når fraud-score
//     krysser FRAUD_FLAG_THRESHOLD.
//   * evaluateFraud — flaggene `self_ip_match`, `no_view_footprint` og
//     `no_ip` settes med riktig vekt.
//
// Hopper over hvis DATABASE_URL ikke er satt — samme mønster som
// inventory-race.integration.test.ts. scripts/run-tests.sh sin guard
// sørger for at vi kun kjører mot en test-DB.

import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { and, eq, sql } from "drizzle-orm";

import { db } from "../db";
import {
  affiliateCommissions,
  affiliatePartnerConfigs,
  sessions,
} from "@shared/schema";
import {
  evaluateFraud,
  processPostback,
  FRAUD_FLAG_THRESHOLD,
} from "./affiliate-postback-service";

const HAS_DB = !!process.env.DATABASE_URL;
const SKIP = HAS_DB ? undefined : "DATABASE_URL ikke satt — hopper over";

const RUN_ID = `${Date.now()}-${Math.floor(Math.random() * 1_000_000)}`;
// Bruk unike partner-IDer per test så de ikke kolliderer på unique-indekser
// eller forurenser hverandres fraud-tellinger.
const PARTNER_IDEMP = `pb-idemp-${RUN_ID}`;
const PARTNER_FLAGGED = `pb-flag-${RUN_ID}`;
const PARTNER_FRAUD = `pb-fraud-${RUN_ID}`;

async function cleanupPartner(partnerId: string): Promise<void> {
  await db.delete(affiliateCommissions).where(eq(affiliateCommissions.partnerId, partnerId));
  await db.delete(affiliatePartnerConfigs).where(eq(affiliatePartnerConfigs.partnerId, partnerId));
}

// evaluateFraud kjører `SELECT 1 FROM sessions WHERE ip_address = ...`
// via raw SQL. Drizzle-schema-et eksponerer ikke kolonnen, og test-DB-er
// kan mangle den. Sørg for at den finnes (idempotent) før vi kjører
// noen no_view_footprint-relaterte tester.
async function ensureSessionsIpColumn(): Promise<void> {
  await db.execute(sql`ALTER TABLE sessions ADD COLUMN IF NOT EXISTS ip_address text`);
}

describe("affiliate-postback processPostback (Task #2123)", { skip: SKIP }, () => {
  before(async () => {
    await ensureSessionsIpColumn();
  });
  after(async () => {
    await cleanupPartner(PARTNER_IDEMP);
    await cleanupPartner(PARTNER_FLAGGED);
  });

  it("oppretter ny rad med riktig commissionAmountOre og er idempotent på (partnerId, externalConversionId)", async () => {
    const externalId = `ext-${RUN_ID}-1`;
    const baseAmountOre = 50_000; // 500 kr

    const first = await processPostback({
      partnerId: PARTNER_IDEMP,
      externalId,
      baseAmountOre,
      // Sett en IP som finnes som session-fotavtrykk for å unngå
      // no_view_footprint-flagget. Vi seeder en session under for samme IP.
      ip: null,
    });

    assert.equal(first.duplicate, undefined, "første kall skal IKKE være duplicate");
    assert.ok(first.commissionId, "skal returnere commissionId");

    // Default rate er 1000 bps = 10 % → 50 000 øre * 10 % = 5 000 øre.
    const [row] = await db
      .select()
      .from(affiliateCommissions)
      .where(eq(affiliateCommissions.id, first.commissionId))
      .limit(1);
    assert.ok(row, "raden skal eksistere i affiliate_commissions");
    assert.equal(row.baseAmountOre, baseAmountOre);
    assert.equal(row.commissionRateBps, 1000);
    assert.equal(row.commissionAmountOre, 5_000);
    assert.equal(row.source, "postback");
    assert.equal(row.externalConversionId, externalId);

    // Andre kall med samme externalId → duplicate, samme commissionId, ingen ny rad.
    const second = await processPostback({
      partnerId: PARTNER_IDEMP,
      externalId,
      baseAmountOre: 999_999, // skal IKKE skrive over noe
      ip: null,
    });
    assert.equal(second.duplicate, true, "andre kall skal være duplicate");
    assert.equal(second.commissionId, first.commissionId, "samme commissionId");

    const allRows = await db
      .select({ id: affiliateCommissions.id })
      .from(affiliateCommissions)
      .where(and(
        eq(affiliateCommissions.partnerId, PARTNER_IDEMP),
        eq(affiliateCommissions.externalConversionId, externalId),
      ));
    assert.equal(allRows.length, 1, "skal kun finnes én rad for (partnerId, externalId)");
  });

  it("setter status='flagged' og reviewState='pending_review' når fraud-score >= FRAUD_FLAG_THRESHOLD", async () => {
    // Forhånds-konfigurer partner med selfIp så self_ip_match (vekt 60)
    // alene tipper over terskelen (50).
    const SELF_IP = "203.0.113.42";
    await db
      .insert(affiliatePartnerConfigs)
      .values({
        partnerId: PARTNER_FLAGGED,
        commissionRateBps: 1000,
        payoutDayOfMonth: 15,
        selfIp: SELF_IP,
      });

    const out = await processPostback({
      partnerId: PARTNER_FLAGGED,
      externalId: `ext-${RUN_ID}-flag`,
      baseAmountOre: 10_000,
      ip: SELF_IP,
    });

    assert.ok(out.fraudScore >= FRAUD_FLAG_THRESHOLD, `fraudScore (${out.fraudScore}) skal være >= ${FRAUD_FLAG_THRESHOLD}`);
    assert.equal(out.status, "flagged");
    assert.equal(out.reviewState, "pending_review");
    assert.ok(out.fraudFlags.includes("self_ip_match"));

    // DB-raden skal speile det samme.
    const [row] = await db
      .select()
      .from(affiliateCommissions)
      .where(eq(affiliateCommissions.id, out.commissionId))
      .limit(1);
    assert.equal(row?.status, "flagged");
    assert.equal(row?.reviewState, "pending_review");
    assert.equal(row?.clickIp, SELF_IP);
  });
});

describe("affiliate-postback evaluateFraud (Task #2123)", { skip: SKIP }, () => {
  before(async () => {
    await ensureSessionsIpColumn();
  });
  // Bruk en helt egen partnerId for evaluateFraud — vi kjører bare lese-
  // queries (sessions / affiliate_commissions / partners), så vi trenger
  // ingen seed-data. Garbage-collection er onødvendig.
  const partnerId = PARTNER_FRAUD;

  it("self_ip_match: ip == selfIp → flagg + score >= 60", async () => {
    const ip = "198.51.100.7";
    const result = await evaluateFraud({ partnerId, ip, selfIp: ip });
    assert.ok(result.flags.includes("self_ip_match"), "skal inneholde self_ip_match");
    assert.ok(result.score >= 60, `score (${result.score}) skal være >= 60`);
  });

  it("no_view_footprint: ukjent IP uten sessions → flagg + score >= 30", async () => {
    // Bruk en IP som garantert ikke har sessions-fotavtrykk.
    const ip = `10.250.${Math.floor(Math.random() * 255)}.${Math.floor(Math.random() * 255)}-${RUN_ID}`;
    const result = await evaluateFraud({ partnerId, ip, selfIp: null });
    assert.ok(result.flags.includes("no_view_footprint"), "skal inneholde no_view_footprint");
    assert.ok(!result.flags.includes("self_ip_match"));
    assert.ok(result.score >= 30, `score (${result.score}) skal være >= 30`);
  });

  it("no_view_footprint settes IKKE når IP-en faktisk har sessions-fotavtrykk siste 24t", async () => {
    const ip = `192.0.2.${Math.floor(Math.random() * 255)}`;
    const visitorId = `vis-${RUN_ID}-${Math.random().toString(36).slice(2, 8)}`;
    await db.insert(sessions).values({
      visitorId,
      tenantId: "matrixcore",
    });
    // sessions-tabellen i Drizzle har ingen ip_address-kolonne, men
    // raw-spørringen i evaluateFraud leser direkte fra DB. Sett IP-en
    // via raw SQL slik at det faktisk treffer query-en.
    await db.execute(sql`
      UPDATE sessions SET ip_address = ${ip}, first_seen = NOW()
      WHERE visitor_id = ${visitorId}
    `);

    try {
      const result = await evaluateFraud({ partnerId, ip, selfIp: null });
      assert.ok(!result.flags.includes("no_view_footprint"),
        `skal IKKE inneholde no_view_footprint når IP har fotavtrykk (flags=${result.flags.join(",")})`);
    } finally {
      await db.delete(sessions).where(eq(sessions.visitorId, visitorId));
    }
  });

  it("no_ip: ip=null → flagg + score >= 10, og IKKE self_ip_match/no_view_footprint", async () => {
    const result = await evaluateFraud({ partnerId, ip: null, selfIp: "198.51.100.99" });
    assert.ok(result.flags.includes("no_ip"), "skal inneholde no_ip");
    assert.ok(!result.flags.includes("self_ip_match"), "uten ip kan vi ikke matche selfIp");
    assert.ok(!result.flags.includes("no_view_footprint"), "no_view_footprint krever en ip");
    assert.ok(result.score >= 10, `score (${result.score}) skal være >= 10`);
  });
});
