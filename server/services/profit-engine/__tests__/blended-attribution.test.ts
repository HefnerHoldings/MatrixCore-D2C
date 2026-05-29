// Task #3022 — Unit-tester for blended-attribution.
//
// Dekker:
//  1) normalizeUtmSourceToChannel: alle nøkkel-kanaler + edge-cases
//  2) attributeOrder — last_touch: 100 % på siste kanal uansett priors
//  3) attributeOrder — last_touch med tomme priors
//  4) attributeOrder — time_decay: sum = 1, nyeste eksponering vektes mest
//  5) attributeOrder — time_decay uten priors → fallback til last_touch
//  6) attributeOrder — position_based: 40/20/40 fordeling
//  7) attributeOrder — position_based kollapser samme kanal
//  8) attributeOrder — position_based 2 eksponeringer (ingen middle)
import { test } from "node:test";
import { strict as assert } from "node:assert";
import {
  normalizeUtmSourceToChannel,
  attributeOrder,
} from "../blended-attribution";

// ---------------------------------------------------------------------------
// normalizeUtmSourceToChannel
// ---------------------------------------------------------------------------
test("normalizeUtmSourceToChannel: facebook-varianter → meta", () => {
  assert.equal(normalizeUtmSourceToChannel("facebook"), "meta");
  assert.equal(normalizeUtmSourceToChannel("meta"), "meta");
  assert.equal(normalizeUtmSourceToChannel("instagram"), "meta");
  assert.equal(normalizeUtmSourceToChannel("fb"), "meta");
  assert.equal(normalizeUtmSourceToChannel("ig"), "meta");
  assert.equal(normalizeUtmSourceToChannel("FACEBOOK"), "meta");
});

test("normalizeUtmSourceToChannel: google-varianter → google", () => {
  assert.equal(normalizeUtmSourceToChannel("google"), "google");
  assert.equal(normalizeUtmSourceToChannel("adwords"), "google");
  assert.equal(normalizeUtmSourceToChannel("gads"), "google");
});

test("normalizeUtmSourceToChannel: tiktok-varianter → tiktok", () => {
  assert.equal(normalizeUtmSourceToChannel("tiktok"), "tiktok");
  assert.equal(normalizeUtmSourceToChannel("tt"), "tiktok");
});

test("normalizeUtmSourceToChannel: email/newsletter via medium → email", () => {
  assert.equal(normalizeUtmSourceToChannel(null, "email"), "email");
  assert.equal(normalizeUtmSourceToChannel(null, "newsletter"), "email");
  assert.equal(normalizeUtmSourceToChannel("email"), "email");
});

test("normalizeUtmSourceToChannel: null source + null referrer → direct", () => {
  assert.equal(normalizeUtmSourceToChannel(null, null, null), "direct");
  assert.equal(normalizeUtmSourceToChannel("direct"), "direct");
  assert.equal(normalizeUtmSourceToChannel(""), "direct");
});

test("normalizeUtmSourceToChannel: tom source + referrer satt → referral", () => {
  assert.equal(normalizeUtmSourceToChannel("", null, "https://example.com"), "referral");
  assert.equal(normalizeUtmSourceToChannel(null, null, "https://partner.no"), "referral");
});

test("normalizeUtmSourceToChannel: organic via source → organic", () => {
  // NB: null source + null referrer triggerer direct-sjekk FØRST (uansett medium).
  // Organic-mapping krever eksplisitt utm_source="organic" eller s.includes("seo").
  assert.equal(normalizeUtmSourceToChannel("organic"), "organic");
  assert.equal(normalizeUtmSourceToChannel("seo-campaign"), "organic");
  // medium="organic" med tom source → fanges av direct-sjekken
  assert.equal(normalizeUtmSourceToChannel(null, "organic"), "direct");
});

test("normalizeUtmSourceToChannel: ukjent kilde → other", () => {
  assert.equal(normalizeUtmSourceToChannel("pinterest"), "other");
  assert.equal(normalizeUtmSourceToChannel("snapchat"), "other");
  assert.equal(normalizeUtmSourceToChannel("some_random_source"), "other");
});

// ---------------------------------------------------------------------------
// attributeOrder — last_touch
// ---------------------------------------------------------------------------
test("attributeOrder: last_touch — 100 % på siste kanal, ignorerer priors", () => {
  const result = attributeOrder(
    {
      orderId: "o1",
      customerId: "c1",
      visitorId: null,
      createdAt: new Date(),
      utmSource: "google",
      utmMedium: null,
      utmCampaign: "xmas2025",
      referrer: null,
      priorExposures: [{ channel: "meta", daysAgo: 5 }],
    },
    "last_touch",
  );
  assert.equal(result.length, 1);
  assert.equal(result[0].channel, "google");
  assert.equal(result[0].weight, 1);
  assert.equal(result[0].campaign, "xmas2025");
});

test("attributeOrder: last_touch med tomme priors → 100 % siste", () => {
  const result = attributeOrder(
    {
      orderId: "o2",
      customerId: null,
      visitorId: null,
      createdAt: new Date(),
      utmSource: "meta",
      utmMedium: null,
      utmCampaign: null,
      referrer: null,
      priorExposures: [],
    },
    "last_touch",
  );
  assert.equal(result.length, 1);
  assert.equal(result[0].channel, "meta");
  assert.ok(Math.abs(result[0].weight - 1) < 0.0001);
  assert.equal(result[0].campaign, null);
});

// ---------------------------------------------------------------------------
// attributeOrder — time_decay
// ---------------------------------------------------------------------------
test("attributeOrder: time_decay — sum av vekter = 1.0", () => {
  const result = attributeOrder(
    {
      orderId: "o3",
      customerId: "c3",
      visitorId: null,
      createdAt: new Date(),
      utmSource: "google",
      utmMedium: null,
      utmCampaign: null,
      referrer: null,
      priorExposures: [
        { channel: "meta", daysAgo: 14 },
        { channel: "email", daysAgo: 7 },
      ],
    },
    "time_decay",
  );
  const total = result.reduce((s, w) => s + w.weight, 0);
  assert.ok(
    Math.abs(total - 1) < 0.0001,
    `sum vekter=${total.toFixed(6)} skal være 1`,
  );
});

test("attributeOrder: time_decay — siste eksponering veier tyngst", () => {
  const result = attributeOrder(
    {
      orderId: "o4",
      customerId: "c4",
      visitorId: null,
      createdAt: new Date(),
      utmSource: "google",
      utmMedium: null,
      utmCampaign: null,
      referrer: null,
      priorExposures: [
        { channel: "meta", daysAgo: 21 },
        { channel: "email", daysAgo: 7 },
      ],
    },
    "time_decay",
  );
  const googleWeight = result.find((w) => w.channel === "google")?.weight ?? 0;
  const metaWeight = result.find((w) => w.channel === "meta")?.weight ?? 0;
  assert.ok(
    googleWeight > metaWeight,
    `google (nyest, daysAgo=0) vekt=${googleWeight.toFixed(4)} skal > meta (eldst, daysAgo=21) vekt=${metaWeight.toFixed(4)}`,
  );
});

test("attributeOrder: time_decay uten priors → last_touch-fallback", () => {
  const result = attributeOrder(
    {
      orderId: "o5",
      customerId: "c5",
      visitorId: null,
      createdAt: new Date(),
      utmSource: "tiktok",
      utmMedium: null,
      utmCampaign: null,
      referrer: null,
      priorExposures: undefined,
    },
    "time_decay",
  );
  assert.equal(result.length, 1);
  assert.equal(result[0].channel, "tiktok");
  assert.equal(result[0].weight, 1);
});

// ---------------------------------------------------------------------------
// attributeOrder — position_based
// ---------------------------------------------------------------------------
test("attributeOrder: position_based — 40/20/40 med 3 eksponeringer", () => {
  const result = attributeOrder(
    {
      orderId: "o6",
      customerId: "c6",
      visitorId: null,
      createdAt: new Date(),
      utmSource: "google",
      utmMedium: null,
      utmCampaign: null,
      referrer: null,
      priorExposures: [
        { channel: "meta", daysAgo: 14 }, // first
        { channel: "email", daysAgo: 7 }, // middle
      ],
    },
    "position_based",
  );
  const total = result.reduce((s, w) => s + w.weight, 0);
  assert.ok(Math.abs(total - 1) < 0.0001, `sum vekter=${total.toFixed(6)} skal være 1`);

  // meta = first (40%), google = last (40%), email = middle (20%)
  const metaWeight = result.find((w) => w.channel === "meta")?.weight ?? 0;
  const googleWeight = result.find((w) => w.channel === "google")?.weight ?? 0;
  const emailWeight = result.find((w) => w.channel === "email")?.weight ?? 0;
  assert.ok(
    Math.abs(metaWeight - 0.4) < 0.0001,
    `meta (first) vekt=${metaWeight.toFixed(4)} skal være 0.40`,
  );
  assert.ok(
    Math.abs(googleWeight - 0.4) < 0.0001,
    `google (last) vekt=${googleWeight.toFixed(4)} skal være 0.40`,
  );
  assert.ok(
    Math.abs(emailWeight - 0.2) < 0.0001,
    `email (middle) vekt=${emailWeight.toFixed(4)} skal være 0.20`,
  );
});

test("attributeOrder: position_based — kun 2 eksponeringer, ingen middle", () => {
  // sorted: [meta(daysAgo=7), google(daysAgo=0)] → first=meta (0.4), last=google (0.4).
  // Med kun 2 eksponeringer og ingen middle: raw=[0.4, 0.4], sum=0.8.
  // Normalisert: meta=0.5, google=0.5.
  const result = attributeOrder(
    {
      orderId: "o7",
      customerId: "c7",
      visitorId: null,
      createdAt: new Date(),
      utmSource: "google",
      utmMedium: null,
      utmCampaign: null,
      referrer: null,
      priorExposures: [{ channel: "meta", daysAgo: 7 }],
    },
    "position_based",
  );
  const total = result.reduce((s, w) => s + w.weight, 0);
  assert.ok(Math.abs(total - 1) < 0.0001, `sum vekter=${total.toFixed(6)} skal være 1`);
  const metaWeight = result.find((w) => w.channel === "meta")?.weight ?? 0;
  const googleWeight = result.find((w) => w.channel === "google")?.weight ?? 0;
  // Begge kanalene får 0.5 etter normalisering (0.4 / 0.8 = 0.5).
  assert.ok(
    Math.abs(metaWeight - 0.5) < 0.0001,
    `meta (first) vekt=${metaWeight.toFixed(4)} skal være 0.50 etter normalisering`,
  );
  assert.ok(
    Math.abs(googleWeight - 0.5) < 0.0001,
    `google (last) vekt=${googleWeight.toFixed(4)} skal være 0.50 etter normalisering`,
  );
});

test("attributeOrder: position_based — samme kanal kollapser til én bucket", () => {
  const result = attributeOrder(
    {
      orderId: "o8",
      customerId: "c8",
      visitorId: null,
      createdAt: new Date(),
      utmSource: "meta",
      utmMedium: null,
      utmCampaign: null,
      referrer: null,
      priorExposures: [{ channel: "meta", daysAgo: 7 }],
    },
    "position_based",
  );
  assert.equal(result.length, 1, "samme kanal skal kollapses til én rad");
  assert.equal(result[0].channel, "meta");
  assert.ok(Math.abs(result[0].weight - 1) < 0.0001);
});
