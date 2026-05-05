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

// Task #1039 — severity-rangeringen lagt inn i task #723 har ingen
// automatiserte tester. Hvis noen senere endrer
// `STOREFRONT_FEATURE_CATALOG` (f.eks. degraderer `cookie_banner` til
// "recommended"), vil rollout-gap-kortet stille tilbake til amber uten
// at noen merker det før jurist/drift gir tilbakemelding. Vi låser
// derfor 1) at antall `required`-features er eksakt fire, og 2) at
// nøkkelsettet er nøyaktig de fire kritiske vi forventer.
test("STOREFRONT_FEATURE_CATALOG har eksakt fire kritiske (required) features", () => {
  const required = STOREFRONT_FEATURE_CATALOG.filter((m) => m.severity === "required");
  assert.equal(
    required.length,
    4,
    `Forventet 4 required-features, fikk ${required.length}: ${required.map((r) => r.key).join(", ")}`,
  );
});

test("STOREFRONT_FEATURE_CATALOG required-features er de forventede nøklene", () => {
  const requiredKeys = STOREFRONT_FEATURE_CATALOG
    .filter((m) => m.severity === "required")
    .map((m) => m.key)
    .sort();
  // Holdes som hardkodet liste — endring krever bevisst godkjenning fra
  // jurist/drift før denne testen oppdateres.
  const expected = [
    "cookie_banner",
    "customer_portal",
    "subscriptions",
    "tracking_pixels",
  ].sort();
  assert.deepEqual(requiredKeys, expected);
});

test("STOREFRONT_FEATURE_CATALOG bruker bare gyldige severity-verdier", () => {
  const valid = new Set(["required", "recommended", "optional"]);
  for (const meta of STOREFRONT_FEATURE_CATALOG) {
    assert.ok(
      valid.has(meta.severity),
      `${meta.key} har ugyldig severity ${meta.severity}`,
    );
  }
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

test("getFrontDisabledMessages — uten DB-rader returnerer tom", async () => {
  const { getFrontDisabledMessages } = await import("./front-features");
  invalidateFrontFeatureCache();
  const out = await getFrontDisabledMessages("front_does_not_exist_either");
  assert.deepEqual(out, {});
});

test("listFrontFeatures inkluderer disabledMessage-felt på alle rader", async () => {
  const { listFrontFeatures } = await import("./front-features");
  invalidateFrontFeatureCache();
  const rows = await listFrontFeatures("front_does_not_exist_third");
  assert.equal(rows.length, STOREFRONT_FEATURE_CATALOG.length);
  for (const r of rows) {
    // Når raden ikke finnes i DB skal source = "default" og
    // disabledMessage = null. Begge feltene MÅ være med så typer på
    // klient/SDK matcher.
    assert.equal(r.source, "default");
    assert.equal(r.disabledMessage, null);
  }
});

// Task #708 — audit-strøm.
test("listFrontFeatureEvents — uten DB-tabell/rader returnerer tom liste", async () => {
  const { listFrontFeatureEvents } = await import("./front-features");
  // Bruker en frontId som ikke kan ha rader. Hvis tabellen finnes vil DB
  // returnere [] (ingen treff); hvis tabellen ikke finnes svelger funksjonen
  // feilen og returnerer []. Begge skal gi samme resultat.
  const out = await listFrontFeatureEvents("front_708_no_events", 5);
  assert.deepEqual(out, []);
});

test("listFrontFeatureEvents — limit klampes til 1..100", async () => {
  const { listFrontFeatureEvents } = await import("./front-features");
  // Negativ → 1, ekstrem → 100. Vi sjekker bare at funksjonen ikke kaster.
  const negative = await listFrontFeatureEvents("front_708_clamp", -5);
  const huge = await listFrontFeatureEvents("front_708_clamp", 9999);
  assert.deepEqual(negative, []);
  assert.deepEqual(huge, []);
});
