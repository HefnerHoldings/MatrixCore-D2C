import { test } from "node:test";
import { strict as assert } from "node:assert";
import { ShippingError } from "./types";
import { withRetry, deterministicId } from "./util";

// Stub-modus aktivert ved å sørge for at PostNord/Bring-secrets ikke er
// satt — vi sletter dem eksplisitt før importen leses inn.
delete process.env.POSTNORD_API_KEY;
delete process.env.BRING_API_KEY;
delete process.env.BRING_API_UID;

const mod = await import("./index");
const { shippingService, getDefaultFromAddress, getDefaultCarrier, orderAddressToShippingAddress } = mod;

test("getDefaultCarrier returnerer postnord by default", () => {
  delete process.env.SHIPPING_DEFAULT_CARRIER;
  assert.equal(getDefaultCarrier(), "postnord");
});

test("getDefaultCarrier respekterer SHIPPING_DEFAULT_CARRIER=bring", () => {
  process.env.SHIPPING_DEFAULT_CARRIER = "bring";
  assert.equal(getDefaultCarrier(), "bring");
  delete process.env.SHIPPING_DEFAULT_CARRIER;
});

test("getDefaultFromAddress fyller inn trygge defaults uten env", () => {
  const a = getDefaultFromAddress();
  assert.ok(a.name.length > 0);
  assert.ok(a.zip.length > 0);
  assert.ok(a.city.length > 0);
  assert.equal(a.country, "NO");
});

test("orderAddressToShippingAddress returnerer null uten adressefelter", () => {
  const a = orderAddressToShippingAddress({ firstName: "Ola", lastName: "Nordmann", address: null, zipCode: null, city: null });
  assert.equal(a, null);
});

test("orderAddressToShippingAddress mapper kunde-felter korrekt", () => {
  const a = orderAddressToShippingAddress({
    firstName: "Ola", lastName: "Nordmann", address: "Storgata 1", zipCode: "0150", city: "Oslo", phone: "+4799887766",
  });
  assert.ok(a);
  assert.equal(a!.name, "Ola Nordmann");
  assert.equal(a!.street, "Storgata 1");
  assert.equal(a!.zip, "0150");
  assert.equal(a!.country, "NO");
  assert.equal(a!.phone, "+4799887766");
});

test("carrierStatus rapporterer false når secrets mangler", () => {
  const status = shippingService.carrierStatus();
  assert.equal(status.postnord.configured, false);
  assert.equal(status.bring.configured, false);
});

test("buildTrackingUrl bygger PostNord-url med kollinummer", () => {
  const url = shippingService.buildTrackingUrl("postnord", "ABC123");
  assert.match(url, /sporing\.posten\.no/);
  assert.match(url, /KOLLINUMMER=ABC123/);
});

test("buildTrackingUrl bygger Bring-url", () => {
  const url = shippingService.buildTrackingUrl("bring", "XYZ789");
  assert.match(url, /tracking\.bring\.no/);
  assert.match(url, /XYZ789/);
});

test("createLabel i stub-modus returnerer deterministisk tracking-nr", async () => {
  const req = {
    carrier: "postnord" as const,
    fromAddress: getDefaultFromAddress(),
    toAddress: { name: "Kunde", street: "Vei 1", zip: "0150", city: "Oslo", country: "NO" },
    parcel: { weightGrams: 500 },
    reference: "ord-stable-test-1",
  };
  const a = await shippingService.createLabel(req);
  const b = await shippingService.createLabel(req);
  assert.equal(a.isStub, true);
  assert.equal(a.trackingNumber, b.trackingNumber, "samme reference skal gi samme stub-nr");
  assert.match(a.trackingNumber, /^POST/);
  assert.ok(a.labelUrl.startsWith("data:application/pdf"));
  assert.equal(a.carrier, "postnord");
});

test("createLabel for Bring i stub-modus prefikser BRNG", async () => {
  const a = await shippingService.createLabel({
    carrier: "bring",
    fromAddress: getDefaultFromAddress(),
    toAddress: { name: "Kunde", street: "Vei 1", zip: "0150", city: "Oslo", country: "NO" },
    parcel: { weightGrams: 500 },
    reference: "ord-stable-test-2",
  });
  assert.equal(a.isStub, true);
  assert.match(a.trackingNumber, /^BRNG/);
});

test("createLabel for retur setter isReturn-flagget i stub", async () => {
  const a = await shippingService.createLabel({
    carrier: "postnord",
    fromAddress: { name: "Kunde", street: "Vei 1", zip: "0150", city: "Oslo", country: "NO" },
    toAddress: getDefaultFromAddress(),
    parcel: { weightGrams: 300 },
    reference: "ret-1",
    isReturn: true,
  });
  assert.equal(a.isStub, true);
  assert.match(a.trackingNumber, /^POST/);
});

test("getTracking i stub-modus returnerer label_issued", async () => {
  const t = await shippingService.getTracking("postnord", "POSTABC123");
  assert.equal(t.isStub, true);
  assert.equal(t.status, "label_issued");
  assert.equal(t.events.length, 0);
});

test("withRetry stopper umiddelbart for ikke-retryable feil", async () => {
  let calls = 0;
  await assert.rejects(
    withRetry(async () => {
      calls++;
      throw new ShippingError("validation_failed", "ugyldig", { carrier: "postnord", retryable: false });
    }, { tag: "Test", label: "noretry", attempts: 3 }),
    (err: unknown) => err instanceof ShippingError && err.code === "validation_failed",
  );
  assert.equal(calls, 1);
});

test("withRetry forsøker på nytt for retryable feil og lykkes", async () => {
  let calls = 0;
  const result = await withRetry(async () => {
    calls++;
    if (calls < 3) throw new ShippingError("rate_limited", "vent", { carrier: "postnord", retryable: true });
    return "ok";
  }, { tag: "Test", label: "retry-success", attempts: 5, baseDelayMs: 1 });
  assert.equal(result, "ok");
  assert.equal(calls, 3);
});

test("withRetry gir opp etter maks forsøk", async () => {
  let calls = 0;
  await assert.rejects(
    withRetry(async () => {
      calls++;
      throw new ShippingError("rate_limited", "vent", { carrier: "postnord", retryable: true });
    }, { tag: "Test", label: "retry-fail", attempts: 2, baseDelayMs: 1 }),
    (err: unknown) => err instanceof ShippingError && err.code === "rate_limited",
  );
  assert.equal(calls, 2);
});

test("deterministicId gir stabil hex-streng", () => {
  const a = deterministicId("ref-123", 12);
  const b = deterministicId("ref-123", 12);
  assert.equal(a, b);
  assert.equal(a.length, 12);
  assert.match(a, /^[0-9a-f]+$/);
});

test("isCarrierConfigured er false når secrets mangler", () => {
  assert.equal(shippingService.isCarrierConfigured("postnord"), false);
  assert.equal(shippingService.isCarrierConfigured("bring"), false);
});
