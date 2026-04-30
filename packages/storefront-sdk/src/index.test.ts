import { describe, expect, it } from "vitest";
import { FeatureDisabledError, isFeatureDisabled } from "./index";

describe("isFeatureDisabled", () => {
  it("returnerer true for ekte FeatureDisabledError-instans", () => {
    const err = new FeatureDisabledError("reviews", "demo-front");
    expect(isFeatureDisabled(err)).toBe(true);
  });

  it("returnerer true for plain object med riktig name og feature", () => {
    const errLike = {
      name: "FeatureDisabledError",
      feature: "reviews",
      front: "demo-front",
      message: "Funksjon er av",
    };
    expect(isFeatureDisabled(errLike)).toBe(true);
  });

  it("matcher når scoped feature stemmer overens", () => {
    const err = new FeatureDisabledError("reviews", "demo-front");
    expect(isFeatureDisabled(err, "reviews")).toBe(true);
  });

  it("matcher ikke når scoped feature er en annen", () => {
    const err = new FeatureDisabledError("reviews", "demo-front");
    expect(isFeatureDisabled(err, "checkout")).toBe(false);
  });

  it("returnerer false for vanlig Error", () => {
    expect(isFeatureDisabled(new Error("noe annet"))).toBe(false);
  });

  it("returnerer false for null/undefined/primitiver", () => {
    expect(isFeatureDisabled(null)).toBe(false);
    expect(isFeatureDisabled(undefined)).toBe(false);
    expect(isFeatureDisabled("FeatureDisabledError")).toBe(false);
    expect(isFeatureDisabled(42)).toBe(false);
  });

  it("returnerer false for objekt med riktig name men uten feature-string", () => {
    expect(isFeatureDisabled({ name: "FeatureDisabledError" })).toBe(false);
    expect(
      isFeatureDisabled({ name: "FeatureDisabledError", feature: 123 }),
    ).toBe(false);
  });

  it("returnerer false for objekt med riktig feature men feil name", () => {
    expect(
      isFeatureDisabled({ name: "SomethingElse", feature: "reviews" }),
    ).toBe(false);
  });
});
