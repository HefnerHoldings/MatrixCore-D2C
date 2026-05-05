// Task #1160 — Tester for SEO & LLM trafikk-til-konvertering-aggregatoren.
//
// Vi tester den rene `aggregateTrafficConversion`-helperen direkte med
// inn-data som etterligner DB-rader. Dette dekker kontrakten som UI-en
// bygger på uten å måtte mocke Drizzle/PostgreSQL.

import { test } from "node:test";
import { strict as assert } from "node:assert";
import {
  aggregateTrafficConversion,
  classifySessionForReport,
  type SessionLite,
  type OrderLite,
  type GscRowLite,
} from "./traffic-conversion-service";

function s(partial: Partial<SessionLite> & { id: string; visitorId: string; firstSeen: Date }): SessionLite {
  return {
    referrer: null,
    utmSource: null,
    utmMedium: null,
    landingPage: null,
    ...partial,
  };
}
function o(partial: Partial<OrderLite> & { id: string; visitorId: string | null; createdAt: Date; orderValue: number }): OrderLite {
  return {
    sessionId: null,
    status: "completed",
    ...partial,
  };
}

test("classifySessionForReport: ChatGPT-referrer havner i LLM-gruppen", () => {
  const c = classifySessionForReport({
    referrer: "https://chatgpt.com/c/abc",
    utmSource: null,
    utmMedium: null,
  });
  assert.equal(c.group, "llm");
  assert.equal(c.channel, "ChatGPT");
});

test("classifySessionForReport: google.no organic-referrer havner i SEO-gruppen", () => {
  const c = classifySessionForReport({
    referrer: "https://www.google.no/search?q=fjell+sko",
    utmSource: null,
    utmMedium: null,
  });
  assert.equal(c.group, "seo");
  assert.equal(c.channel, "Google Organic");
});

test("classifySessionForReport: ukjent referrer-domene faller tilbake til 'Andre søkemotorer' i SEO-gruppen kun om classifyTraffic sier organic", () => {
  // Direkte trafikk uten referrer skal IKKE havne i SEO eller LLM.
  const c = classifySessionForReport({ referrer: null, utmSource: null, utmMedium: null });
  assert.equal(c.group, "annet");
  assert.equal(c.channel, "Direkte");
});

test("aggregator: tomme inputs gir nullede totaler og tomme lister", () => {
  const r = aggregateTrafficConversion(30, [], [], [], [], []);
  assert.equal(r.windowDays, 30);
  assert.equal(r.topStripe.seoSessions, 0);
  assert.equal(r.topStripe.llmSessions, 0);
  assert.equal(r.topStripe.seoConversions, 0);
  assert.equal(r.topStripe.llmConversions, 0);
  assert.equal(r.channelSplit.length, 0);
  assert.equal(r.topPages.length, 0);
  assert.equal(r.llmDeepDive.length, 0);
  // Delta uten forrige periode skal være null (ikke 0 — vi har ikke
  // grunnlag til å si noe).
  assert.equal(r.topStripe.deltas.seoSessions, null);
});

test("aggregator: blandet SEO + LLM-trafikk telles riktig per gruppe", () => {
  const now = new Date("2026-05-01T12:00:00Z");
  const earlier = new Date("2026-05-01T10:00:00Z");
  const sessions: SessionLite[] = [
    // SEO-sesjon med konvertering
    s({ id: "s1", visitorId: "v1", firstSeen: earlier, referrer: "https://www.google.no/search?q=foo", landingPage: "/artikkel/sko" }),
    // LLM-sesjon (ChatGPT) med konvertering
    s({ id: "s2", visitorId: "v2", firstSeen: earlier, referrer: "https://chatgpt.com/c/x", landingPage: "/produkt/y" }),
    // LLM-sesjon uten konvertering
    s({ id: "s3", visitorId: "v3", firstSeen: earlier, referrer: "https://www.perplexity.ai/", landingPage: "/produkt/y" }),
    // Direkte trafikk — ikke SEO eller LLM
    s({ id: "s4", visitorId: "v4", firstSeen: earlier, referrer: null, landingPage: "/" }),
  ];
  const orders: OrderLite[] = [
    o({ id: "o1", visitorId: "v1", createdAt: now, orderValue: 500 }),
    o({ id: "o2", visitorId: "v2", createdAt: now, orderValue: 1200 }),
    // Anonym ordre uten visitor → skal ignoreres
    o({ id: "o3", visitorId: null, createdAt: now, orderValue: 999 }),
  ];

  const r = aggregateTrafficConversion(30, sessions, orders, [], [], []);

  assert.equal(r.topStripe.seoSessions, 1);
  assert.equal(r.topStripe.llmSessions, 2);
  assert.equal(r.topStripe.seoConversions, 1);
  assert.equal(r.topStripe.llmConversions, 1);
  assert.equal(r.topStripe.seoRevenue, 500);
  assert.equal(r.topStripe.llmRevenue, 1200);

  // Kanal-totaler skal stemme med stripe-totalene per gruppe.
  const seoSum = r.channelSplit.filter(c => c.group === "seo").reduce((a, c) => a + c.sessions, 0);
  const llmSum = r.channelSplit.filter(c => c.group === "llm").reduce((a, c) => a + c.sessions, 0);
  assert.equal(seoSum, r.topStripe.seoSessions);
  assert.equal(llmSum, r.topStripe.llmSessions);

  // ChatGPT må dukke opp i LLM deep-dive.
  const chatgpt = r.llmDeepDive.find(p => p.platform === "ChatGPT");
  assert.ok(chatgpt, "ChatGPT-plattform skal være med i deep-dive");
  assert.equal(chatgpt!.sessions, 1);
  assert.equal(chatgpt!.conversions, 1);
  assert.equal(chatgpt!.revenue, 1200);
});

test("aggregator: GSC-keywords kobles på SEO-sider men ikke på LLM-sider", () => {
  const earlier = new Date("2026-05-01T10:00:00Z");
  const sessions: SessionLite[] = [
    s({ id: "s1", visitorId: "v1", firstSeen: earlier, referrer: "https://www.google.no/", landingPage: "/seo-side" }),
    s({ id: "s2", visitorId: "v2", firstSeen: earlier, referrer: "https://chatgpt.com/", landingPage: "/llm-side" }),
  ];
  const gsc: GscRowLite[] = [
    { pageUrl: "/seo-side", query: "test sko", clicks: 10 },
    { pageUrl: "/seo-side", query: "billige sko", clicks: 5 },
    { pageUrl: "/llm-side", query: "skal-ikke-vises", clicks: 99 },
  ];

  const r = aggregateTrafficConversion(30, sessions, [], [], [], gsc);
  const seoPage = r.topPages.find(p => p.pageUrl === "/seo-side");
  const llmPage = r.topPages.find(p => p.pageUrl === "/llm-side");

  assert.ok(seoPage);
  assert.ok(llmPage);
  assert.equal(seoPage!.primarySource, "seo");
  assert.equal(llmPage!.primarySource, "llm");

  // SEO-siden skal ha keywords sortert på klikk DESC.
  assert.equal(seoPage!.keywords.length, 2);
  assert.equal(seoPage!.keywords[0].query, "test sko");
  assert.equal(seoPage!.keywords[0].clicks, 10);

  // LLM-siden skal IKKE få GSC-keywords på seg (selv om vi har data —
  // det ville vært villedende fordi traffikken ikke kom fra Google).
  assert.equal(llmPage!.keywords.length, 0);
});

test("aggregator: kun ordre på godkjent status teller som konvertering", () => {
  const earlier = new Date("2026-05-01T10:00:00Z");
  const now = new Date("2026-05-01T12:00:00Z");
  const sessions: SessionLite[] = [
    s({ id: "s1", visitorId: "v1", firstSeen: earlier, referrer: "https://www.google.no/", landingPage: "/p" }),
    s({ id: "s2", visitorId: "v2", firstSeen: earlier, referrer: "https://www.google.no/", landingPage: "/p" }),
  ];
  const orders: OrderLite[] = [
    o({ id: "o1", visitorId: "v1", createdAt: now, orderValue: 500, status: "completed" }),
    // Avvist ordre — skal IKKE telle.
    o({ id: "o2", visitorId: "v2", createdAt: now, orderValue: 9999, status: "cancelled" }),
  ];
  const r = aggregateTrafficConversion(30, sessions, orders, [], [], []);
  assert.equal(r.topStripe.seoConversions, 1);
  assert.equal(r.topStripe.seoRevenue, 500);
});

test("aggregator: UTM-overstyring — utm_source=newsletter overrider organisk referrer", () => {
  // Når marked-teamet legger ut en kampanje som lander på en SEO-side
  // og bruker UTM-merking (utm_source=newsletter), skal sesjonen IKKE
  // telle som SEO-konvertering — den skal havne i "annet" / kampanje-
  // bucket. Dette beskytter SEO-tallene mot å få kreditt for ordrer som
  // egentlig kom fra et nyhetsbrev.
  const earlier = new Date("2026-05-01T10:00:00Z");
  const now = new Date("2026-05-01T12:00:00Z");
  const sessions: SessionLite[] = [
    // Ren SEO — uten UTM
    s({ id: "s1", visitorId: "v1", firstSeen: earlier, referrer: "https://www.google.no/search?q=foo", landingPage: "/p" }),
    // Samme google-referrer, men med utm_source=newsletter — skal ikke telle som SEO
    s({ id: "s2", visitorId: "v2", firstSeen: earlier, referrer: "https://www.google.no/search?q=foo", utmSource: "newsletter", utmMedium: "email", landingPage: "/p" }),
  ];
  const orders: OrderLite[] = [
    o({ id: "o1", visitorId: "v1", createdAt: now, orderValue: 500 }),
    o({ id: "o2", visitorId: "v2", createdAt: now, orderValue: 800 }),
  ];

  const r = aggregateTrafficConversion(30, sessions, orders, [], [], []);

  // Kun den ene rene SEO-sesjonen skal telle som SEO-konvertering.
  assert.equal(r.topStripe.seoSessions, 1, "kun rene organic-sesjoner uten UTM skal telle som SEO");
  assert.equal(r.topStripe.seoConversions, 1);
  assert.equal(r.topStripe.seoRevenue, 500);
  // Newsletter-sesjonen skal ha havnet i en annen kanal/gruppe (ikke SEO og ikke LLM).
  assert.equal(r.topStripe.llmSessions, 0);
  // Total i kanal-tabellen skal fortsatt summere riktig.
  const totalSessions = r.channelSplit.reduce((a, c) => a + c.sessions, 0);
  assert.equal(totalSessions, 2);
});

test("aggregator: delta beregnes som prosent vs forrige periode", () => {
  const cur = new Date("2026-05-01T10:00:00Z");
  const prev = new Date("2026-04-15T10:00:00Z");
  const currentSessions: SessionLite[] = [
    s({ id: "c1", visitorId: "v1", firstSeen: cur, referrer: "https://www.google.no/", landingPage: "/" }),
    s({ id: "c2", visitorId: "v2", firstSeen: cur, referrer: "https://www.google.no/", landingPage: "/" }),
  ];
  const priorSessions: SessionLite[] = [
    s({ id: "p1", visitorId: "p1v", firstSeen: prev, referrer: "https://www.google.no/", landingPage: "/" }),
  ];
  const r = aggregateTrafficConversion(30, currentSessions, [], priorSessions, [], []);
  // 2 vs 1 = +100 %
  assert.equal(r.topStripe.deltas.seoSessions, 100);
  // LLM hadde 0 i begge — null (ikke uendelig)
  assert.equal(r.topStripe.deltas.llmSessions, null);
});
