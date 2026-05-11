// Task #2006 (RR-4) — Unit-tester for regelbasert valg av retur-metode.

import { describe, it } from "node:test";
import { strict as assert } from "node:assert";
import {
  pickReturnMethod,
  DEFAULT_RETURN_METHOD_RULES,
  RETURN_METHODS,
  emailKindForMethod,
  type ReturnMethodRule,
} from "./return-method";

const allMethods = RETURN_METHODS;

describe("pickReturnMethod (RR-4)", () => {
  it("VIP + ordre ≥ 2000kr → pickup_at_home", () => {
    const r = pickReturnMethod({
      parcelWeightGrams: 500,
      orderValueOre: 250_000,
      customerTags: ["vip"],
      availableMethods: allMethods,
      rules: DEFAULT_RETURN_METHOD_RULES,
    });
    assert.equal(r.method, "pickup_at_home");
    assert.equal(r.ruleId, "vip_high_value_pickup");
  });

  it("Tung pakke (> 5kg) → pickup_at_home", () => {
    const r = pickReturnMethod({
      parcelWeightGrams: 6000,
      orderValueOre: 50_000,
      customerTags: [],
      availableMethods: allMethods,
      rules: DEFAULT_RETURN_METHOD_RULES,
    });
    assert.equal(r.method, "pickup_at_home");
    assert.equal(r.ruleId, "heavy_parcel_pickup");
  });

  it("Standard kunde → dropoff_qr", () => {
    const r = pickReturnMethod({
      parcelWeightGrams: 250,
      orderValueOre: 39_900,
      customerTags: [],
      availableMethods: allMethods,
      rules: DEFAULT_RETURN_METHOD_RULES,
    });
    assert.equal(r.method, "dropoff_qr");
    assert.equal(r.ruleId, "default_dropoff_qr");
  });

  it("VIP under ordreverdi-krav → ikke high-value-regelen", () => {
    const r = pickReturnMethod({
      parcelWeightGrams: 250,
      orderValueOre: 50_000,
      customerTags: ["vip"],
      availableMethods: allMethods,
      rules: DEFAULT_RETURN_METHOD_RULES,
    });
    assert.equal(r.method, "dropoff_qr");
  });

  it("Hopper over regler hvis metoden ikke er tilgjengelig", () => {
    const r = pickReturnMethod({
      parcelWeightGrams: 250,
      orderValueOre: 50_000,
      customerTags: [],
      availableMethods: ["printable_label", "mail_to_address"],
      rules: DEFAULT_RETURN_METHOD_RULES,
    });
    assert.equal(r.method, "printable_label");
    assert.equal(r.ruleId, "fallback_priority");
  });

  it("Fall-back til mail_to_address hvis bare den finnes", () => {
    const r = pickReturnMethod({
      parcelWeightGrams: 250,
      orderValueOre: 50_000,
      customerTags: [],
      availableMethods: ["mail_to_address"],
      rules: DEFAULT_RETURN_METHOD_RULES,
    });
    assert.equal(r.method, "mail_to_address");
  });

  it("Custom regel: ordre over 5000kr → printable_label", () => {
    const rules: ReturnMethodRule[] = [{
      id: "high_value_print",
      label: "Høyverdi-ordrer skal sendes med PDF-lapp",
      method: "printable_label",
      minOrderValueOre: 500_000,
    }];
    const r = pickReturnMethod({
      parcelWeightGrams: 300,
      orderValueOre: 600_000,
      customerTags: [],
      availableMethods: allMethods,
      rules,
    });
    assert.equal(r.method, "printable_label");
    assert.equal(r.ruleId, "high_value_print");
  });

  it("Ukjent vekt + heavy_parcel-regel → matcher ikke", () => {
    const r = pickReturnMethod({
      parcelWeightGrams: null,
      orderValueOre: 50_000,
      customerTags: [],
      availableMethods: allMethods,
      rules: DEFAULT_RETURN_METHOD_RULES,
    });
    assert.equal(r.method, "dropoff_qr");
  });
});

describe("emailKindForMethod (RR-4)", () => {
  it("mapper alle metoder til en spesifikk mal-kind", () => {
    assert.equal(emailKindForMethod("printable_label"), "withdrawal_method_printable_label");
    assert.equal(emailKindForMethod("dropoff_qr"), "withdrawal_method_dropoff_qr");
    assert.equal(emailKindForMethod("pickup_at_home"), "withdrawal_method_pickup_at_home");
    assert.equal(emailKindForMethod("mail_to_address"), "withdrawal_method_mail_to_address");
  });
});
