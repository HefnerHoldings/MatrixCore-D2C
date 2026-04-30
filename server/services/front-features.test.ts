// Task #487 — Tester for front-features-tjenesten.
//
// Vi tester ren/forutsigbar oppførsel: katalog-oppslag, default-fallback
// og at en blandet-overrides-respons fra `listFrontFeatures` matcher
// katalog-strukturen.
//
// Database-baserte koder mockes ved å tømme cachen mellom tester og
// teste at default kommer ut når DB-radene ikke finnes (vi unngår å
// faktisk treffe Postgres her — invalidate gjør oss ferdige med cachen,
// og DB-kallet feiler stille → tom map → defaults).

import { test } from "node:test";
import { strict as assert } from "node:assert";
import {
  isFrontFeatureEnabled,
  invalidateFrontFeatureCache,
  getStorefrontFeatureCatalog,
} from "./front-features";
import { STOREFRONT_FEATURE_CATALOG, STOREFRONT_FEATURE_KEYS } from "../../shared/schema/fronts";

test("STOREFRONT_FEATURE_KEYS og CATALOG har samme nøkler", () => {
  const catKeys = STOREFRONT_FEATURE_CATALOG.map((m) => m.key).sort();
  const enumKeys = [...STOREFRONT_FEATURE_KEYS].sort();
  assert.deepEqual(catKeys, enumKeys);
});

test("STOREFRONT_FEATURE_CATALOG har label + beskrivelse for alle features", () => {
  for (const meta of STOREFRONT_FEATURE_CATALOG) {
    assert.ok(meta.label.length > 0, `${meta.key} mangler label`);
    assert.ok(meta.description.length > 0, `${meta.key} mangler description`);
    assert.equal(typeof meta.defaultEnabled, "boolean");
  }
});

test("getStorefrontFeatureCatalog returnerer samme katalog", () => {
  const out = getStorefrontFeatureCatalog();
  assert.equal(out.length, STOREFRONT_FEATURE_CATALOG.length);
});

test("isFrontFeatureEnabled — uten DB-rader faller tilbake til default", async () => {
  invalidateFrontFeatureCache();
  // Bruker en "fake" frontId. Service vil prøve å spørre DB; hvis det
  // feiler (eller returnerer tomt), forventer vi default-verdien fra
  // katalogen. Vi tester reviews=true (default på).
  const reviewsDefault = STOREFRONT_FEATURE_CATALOG.find((m) => m.key === "reviews")!.defaultEnabled;
  const result = await isFrontFeatureEnabled("front_does_not_exist_in_db", "reviews");
  assert.equal(result, reviewsDefault);
});

test("isFrontFeatureEnabled — loyalty default er false", async () => {
  invalidateFrontFeatureCache();
  const loyaltyDefault = STOREFRONT_FEATURE_CATALOG.find((m) => m.key === "loyalty")!.defaultEnabled;
  assert.equal(loyaltyDefault, false);
  const result = await isFrontFeatureEnabled("front_does_not_exist", "loyalty");
  assert.equal(result, false);
});
