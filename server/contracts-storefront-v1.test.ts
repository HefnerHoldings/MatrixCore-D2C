// Task #487 — Tester for storefront-kontrakt v1.
//
// Sikrer at:
//   1. Alle Zod-skjemaer roundtripper på et representativt eksempel.
//   2. Rute-katalogen og feature-gates er konsistent med kontrakten.
//
// Plassert i server/ slik at scripts/run-tests.sh plukker den opp.

import { test } from "node:test";
import { strict as assert } from "node:assert";
import {
  STOREFRONT_API_BASE,
  STOREFRONT_ROUTES,
  ROUTE_FEATURE_GATES,
  product,
  productListResponse,
  category,
  articleSummary,
  theme,
  frontCapabilities,
  checkoutDraftRequest,
  checkoutSubmitRequest,
  reviewSubmitRequest,
  consentRequest,
  trackingEventRequest,
  errorResponse,
} from "../shared/contracts/storefront-v1";
import { STOREFRONT_FEATURE_KEYS } from "../shared/schema/fronts";

test("STOREFRONT_API_BASE er v1-prefiks", () => {
  assert.equal(STOREFRONT_API_BASE, "/api/storefront/v1");
});

test("alle ruter har metode + path-string som starter med /", () => {
  for (const [name, def] of Object.entries(STOREFRONT_ROUTES)) {
    assert.ok(def.method.length > 0, `${name} mangler metode`);
    assert.ok(def.path.startsWith("/"), `${name} path skal starte med /`);
  }
});

test("alle feature-gates peker på kjente feature-keys", () => {
  for (const [route, key] of Object.entries(ROUTE_FEATURE_GATES)) {
    assert.ok(key, `route ${route} har tom gate`);
    assert.ok(
      (STOREFRONT_FEATURE_KEYS as ReadonlyArray<string>).includes(key as string),
      `gate ${key} for ${route} er ikke i STOREFRONT_FEATURE_KEYS`,
    );
  }
});

test("product-skjema validerer en realistisk ressurs", () => {
  const ok = product.parse({
    id: "p_1",
    slug: "test-produkt",
    name: "Test",
    shortDescription: null,
    longDescription: null,
    priceMinor: 19900,
    comparePriceMinor: null,
    currency: "NOK",
    imageUrl: null,
    imageAlt: null,
    inStock: true,
    rating: { average: 4.5, count: 12 },
  });
  assert.equal(ok.priceMinor, 19900);
  assert.throws(() => product.parse({ id: "p", slug: "x", name: "n", priceMinor: -1 }));
});

test("productListResponse aksepterer tom liste", () => {
  const out = productListResponse.parse({ products: [], total: 0 });
  assert.equal(out.total, 0);
});

test("category, articleSummary, theme, capabilities — minimale roundtrips", () => {
  category.parse({
    id: "c1", slug: "c", name: "C",
    description: null, parentId: null, template: null, ogImage: null,
  });
  articleSummary.parse({
    id: "a1", slug: "a", title: "T", excerpt: null, publishedAt: null,
    featuredImageUrl: null, featuredImageAlt: null,
  });
  // Task #710 — theme skal kunne parses BÅDE uten og med portalBg/Card/Deep
  // (alle valgfrie hex-strenger med null-fallback).
  const minimalTheme = theme.parse({
    frontId: "f1", frontSlug: "f", frontName: "F",
    primaryColor: null, logoUrl: null, faviconUrl: null, fonts: null,
    brandingExtra: {},
  });
  assert.equal(minimalTheme.portalBg, null);
  assert.equal(minimalTheme.portalCard, null);
  assert.equal(minimalTheme.portalCardDeep, null);
  const lightTheme = theme.parse({
    frontId: "f1", frontSlug: "f", frontName: "F",
    primaryColor: "#D4AF37", logoUrl: null, faviconUrl: null, fonts: null,
    portalBg: "#F7F6F2", portalCard: "#FFFFFF", portalCardDeep: "#EFEDE7",
    brandingExtra: { portalBg: "#F7F6F2", portalCard: "#FFFFFF", portalCardDeep: "#EFEDE7" },
  });
  assert.equal(lightTheme.portalBg, "#F7F6F2");
  assert.equal(lightTheme.portalCard, "#FFFFFF");
  assert.equal(lightTheme.portalCardDeep, "#EFEDE7");
  // Task #487 + #537 — frontCapabilities skal kunne parses både uten
  // og med `disabledMessages`. Default-verdien er tom record.
  const minimal = frontCapabilities.parse({ frontId: "f1", frontSlug: "f", features: { reviews: true } });
  assert.deepEqual(minimal.disabledMessages, {});
  const withMsg = frontCapabilities.parse({
    frontId: "f1",
    frontSlug: "f",
    features: { reviews: false },
    disabledMessages: { reviews: "Vi samler ikke anmeldelser ennå — kom snart!" },
  });
  assert.equal(withMsg.disabledMessages.reviews, "Vi samler ikke anmeldelser ennå — kom snart!");
});

test("checkoutDraftRequest krever minst én linje", () => {
  assert.throws(() => checkoutDraftRequest.parse({ lines: [], customer: {} }));
  const ok = checkoutDraftRequest.parse({
    lines: [{ productId: "p", qty: 1 }],
    customer: {},
  });
  assert.equal(ok.lines.length, 1);
});

test("checkoutSubmitRequest krever full customer", () => {
  assert.throws(() => checkoutSubmitRequest.parse({
    lines: [{ productId: "p", qty: 1 }],
    customer: { email: "ole@example.com" },
  }));
  const ok = checkoutSubmitRequest.parse({
    lines: [{ productId: "p", qty: 1 }],
    customer: {
      email: "ole@example.com", firstName: "Ole", lastName: "N",
      phone: "+4799887766", address: "Veg 1", zipCode: "0001",
      city: "Oslo", country: "NO",
    },
  });
  assert.equal(ok.customer.email, "ole@example.com");
});

test("reviewSubmitRequest validerer rating 1-5", () => {
  assert.throws(() => reviewSubmitRequest.parse({
    customerName: "K", customerEmail: "k@x.no", rating: 6, body: "Bra",
  }));
});

test("consentRequest har eksplisitt kind-enum", () => {
  assert.throws(() => consentRequest.parse({ kind: "ukjent", granted: true }));
  const ok = consentRequest.parse({ kind: "marketing", granted: true });
  assert.equal(ok.granted, true);
});

test("trackingEventRequest godtar minimal payload", () => {
  const ok = trackingEventRequest.parse({ eventName: "PageView" });
  assert.equal(ok.eventName, "PageView");
});

test("errorResponse — feature_disabled-form er gyldig", () => {
  errorResponse.parse({
    error: "feature_disabled",
    feature: "reviews",
    front: "demo",
    message: "Off",
  });
});
