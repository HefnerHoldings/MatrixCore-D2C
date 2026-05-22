// Task #3037 — Dekning for GA4 Measurement Protocol-adapteren.
//
// Adapteren bygger mp/collect-payload, mapper consent til Consent Mode v2-
// flagg, og må feile ren-t (uten å throwe) når api_secret mangler. Vi
// følger samme mønster som brevo.test.ts: node:test + mock av globalThis.fetch
// slik at testen plugges inn i scripts/run-tests.sh uten ekstra config.

import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";

import { ga4MeasurementProtocolAdapter } from "./ga4-measurement-protocol";
import type { CdpDestination } from "@shared/schema";
import type { DestinationActivationEvent } from "@shared/contracts/cdp-activation";

interface MockCall { url: string; init?: RequestInit }

const originalFetch = globalThis.fetch;

function installFetchMock(handler: (call: MockCall) => Response | Promise<Response>): MockCall[] {
  const calls: MockCall[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : (input as Request).url;
    const call: MockCall = { url, init };
    calls.push(call);
    return handler(call);
  }) as typeof fetch;
  return calls;
}

function makeDestination(overrides: { settings?: Record<string, unknown>; credentials?: Record<string, unknown> } = {}): CdpDestination {
  return {
    id: "dest-ga4-1",
    type: "ga4_measurement_protocol",
    settings: { measurementId: "G-ABC123", ...(overrides.settings ?? {}) },
    credentials: { apiSecret: "secret-xyz", ...(overrides.credentials ?? {}) },
  } as unknown as CdpDestination;
}

function makeEvent(overrides: Partial<DestinationActivationEvent> = {}): DestinationActivationEvent {
  return {
    eventId: "evt-1234567890abcdefXX",
    eventName: "page_view",
    tenantId: "tenant-1",
    frontId: "front-1",
    customerId: null,
    profileId: null,
    anonymousId: "anon-aaa",
    identityKey: null,
    occurredAt: "2026-05-21T12:00:00.000Z",
    payload: { path: "/produkter/foo" },
    consent: { marketing: false, tracking: true, personalization: false },
    destinationId: "dest-ga4-1",
    destinationType: "ga4_measurement_protocol",
    hashedEmail: null,
    hashedPhone: null,
    conversion: null,
    ...overrides,
  } as DestinationActivationEvent;
}

afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe("ga4MeasurementProtocolAdapter.validate", () => {
  it("kaster når measurementId mangler", () => {
    assert.throws(
      () => ga4MeasurementProtocolAdapter.validate(makeDestination({ settings: { measurementId: undefined } })),
      /measurementId mangler/,
    );
  });

  it("kaster når apiSecret mangler", () => {
    assert.throws(
      () => ga4MeasurementProtocolAdapter.validate(makeDestination({ credentials: { apiSecret: undefined } })),
      /apiSecret mangler/,
    );
  });

  it("aksepterer komplett config", () => {
    assert.doesNotThrow(() => ga4MeasurementProtocolAdapter.validate(makeDestination()));
  });
});

describe("ga4MeasurementProtocolAdapter.trackEvent — body-format", () => {
  it("bygger mp/collect-URL med measurement_id og api_secret, og payload med GA4-mapping", async () => {
    const calls = installFetchMock(async () => new Response(null, { status: 204 }));
    const result = await ga4MeasurementProtocolAdapter.trackEvent(makeDestination(), makeEvent({
      eventName: "product_view",
      payload: { item_id: "sku-1", item_name: "Foo" },
    }));

    assert.equal(result.ok, true);
    assert.equal(result.remoteEventId, "evt-1234567890abcdefXX");
    assert.equal(calls.length, 1);
    const call = calls[0]!;
    assert.match(call.url, /^https:\/\/www\.google-analytics\.com\/mp\/collect\?/);
    assert.match(call.url, /measurement_id=G-ABC123/);
    assert.match(call.url, /api_secret=secret-xyz/);

    const body = JSON.parse(String(call.init!.body)) as {
      client_id: string;
      user_id?: string;
      timestamp_micros: number;
      non_personalized_ads: boolean;
      events: Array<{ name: string; params: Record<string, unknown> }>;
      consent: { ad_user_data: string; ad_personalization: string };
    };

    assert.equal(body.client_id, "anon-aaa");
    assert.equal(body.user_id, undefined);
    assert.equal(body.timestamp_micros, new Date("2026-05-21T12:00:00.000Z").getTime() * 1000);
    assert.equal(body.events.length, 1);
    // product_view → view_item via EVENT_NAME_MAP
    assert.equal(body.events[0]!.name, "view_item");
    assert.equal(body.events[0]!.params.item_id, "sku-1");
    assert.equal(body.events[0]!.params.engagement_time_msec, 1);
    assert.equal(body.events[0]!.params.matrixcore_event_id, "evt-1234567890abcdefXX");
  });

  it("ukjent event-navn faller til normalisert lower-snake-case", async () => {
    const calls = installFetchMock(async () => new Response(null, { status: 204 }));
    await ga4MeasurementProtocolAdapter.trackEvent(makeDestination(), makeEvent({ eventName: "Newsletter-Signup!" }));
    const body = JSON.parse(String(calls[0]!.init!.body)) as { events: Array<{ name: string }> };
    assert.equal(body.events[0]!.name, "newsletter_signup_");
  });

  it("conversion-payload skriver currency/value/transaction_id i øre→kr-konvertering", async () => {
    const calls = installFetchMock(async () => new Response(null, { status: 204 }));
    await ga4MeasurementProtocolAdapter.trackEvent(makeDestination(), makeEvent({
      eventName: "purchase",
      conversion: { valueOre: 12345, currency: "NOK", orderId: "ord-1" },
    }));
    const body = JSON.parse(String(calls[0]!.init!.body)) as { events: Array<{ name: string; params: Record<string, unknown> }> };
    assert.equal(body.events[0]!.name, "purchase");
    assert.equal(body.events[0]!.params.currency, "NOK");
    assert.equal(body.events[0]!.params.value, 123.45);
    assert.equal(body.events[0]!.params.transaction_id, "ord-1");
  });

  it("client_id faller tilbake fra anonymousId → customerId → identityKey → eventId-prefiks", async () => {
    const calls = installFetchMock(async () => new Response(null, { status: 204 }));
    await ga4MeasurementProtocolAdapter.trackEvent(makeDestination(), makeEvent({
      anonymousId: null,
      customerId: "cust-99",
    }));
    let body = JSON.parse(String(calls[0]!.init!.body)) as { client_id: string; user_id?: string };
    assert.equal(body.client_id, "cust-99");
    assert.equal(body.user_id, "cust-99");

    await ga4MeasurementProtocolAdapter.trackEvent(makeDestination(), makeEvent({
      anonymousId: null,
      customerId: null,
      identityKey: "idk-7",
    }));
    body = JSON.parse(String(calls[1]!.init!.body)) as { client_id: string; user_id?: string };
    assert.equal(body.client_id, "idk-7");

    await ga4MeasurementProtocolAdapter.trackEvent(makeDestination(), makeEvent({
      anonymousId: null,
      customerId: null,
      identityKey: null,
      eventId: "evt-abcdefghij1234567890",
    }));
    body = JSON.parse(String(calls[2]!.init!.body)) as { client_id: string };
    assert.equal(body.client_id, "mc-evt-abcdefghij12");
  });
});

describe("ga4MeasurementProtocolAdapter.trackEvent — consent-flagg", () => {
  it("marketing+personalization GRANTED når consent er satt", async () => {
    const calls = installFetchMock(async () => new Response(null, { status: 204 }));
    await ga4MeasurementProtocolAdapter.trackEvent(makeDestination(), makeEvent({
      consent: { marketing: true, tracking: true, personalization: true },
    }));
    const body = JSON.parse(String(calls[0]!.init!.body)) as {
      non_personalized_ads: boolean;
      consent: { ad_user_data: string; ad_personalization: string };
    };
    assert.equal(body.consent.ad_user_data, "GRANTED");
    assert.equal(body.consent.ad_personalization, "GRANTED");
    assert.equal(body.non_personalized_ads, false);
  });

  it("DENIED når consent mangler, og non_personalized_ads=true", async () => {
    const calls = installFetchMock(async () => new Response(null, { status: 204 }));
    await ga4MeasurementProtocolAdapter.trackEvent(makeDestination(), makeEvent({
      consent: { marketing: false, tracking: true, personalization: false },
    }));
    const body = JSON.parse(String(calls[0]!.init!.body)) as {
      non_personalized_ads: boolean;
      consent: { ad_user_data: string; ad_personalization: string };
    };
    assert.equal(body.consent.ad_user_data, "DENIED");
    assert.equal(body.consent.ad_personalization, "DENIED");
    assert.equal(body.non_personalized_ads, true);
  });
});

describe("ga4MeasurementProtocolAdapter.trackEvent — error-håndtering", () => {
  it("returnerer ok:false uten å kaste når apiSecret mangler", async () => {
    const calls = installFetchMock(async () => {
      throw new Error("fetch skulle aldri vært kalt uten api_secret");
    });
    const dest = makeDestination({ credentials: { apiSecret: undefined } });
    const res = await ga4MeasurementProtocolAdapter.trackEvent(dest, makeEvent());
    assert.equal(res.ok, false);
    assert.equal(res.error, "missing_config");
    assert.equal(calls.length, 0);
  });

  it("returnerer ok:false uten å kaste når measurementId mangler", async () => {
    installFetchMock(async () => new Response(null, { status: 204 }));
    const dest = makeDestination({ settings: { measurementId: undefined } });
    const res = await ga4MeasurementProtocolAdapter.trackEvent(dest, makeEvent());
    assert.equal(res.ok, false);
    assert.equal(res.error, "missing_config");
  });

  it("rapporterer http_<status>:<body> ved ikke-2xx-respons", async () => {
    installFetchMock(async () => new Response("bad measurement_id", { status: 400 }));
    const res = await ga4MeasurementProtocolAdapter.trackEvent(makeDestination(), makeEvent());
    assert.equal(res.ok, false);
    assert.match(res.error ?? "", /^http_400:bad measurement_id/);
  });

  it("svelger fetch-exception og returnerer error-streng", async () => {
    installFetchMock(async () => { throw new Error("network down"); });
    const res = await ga4MeasurementProtocolAdapter.trackEvent(makeDestination(), makeEvent());
    assert.equal(res.ok, false);
    assert.match(res.error ?? "", /network down/);
  });
});
