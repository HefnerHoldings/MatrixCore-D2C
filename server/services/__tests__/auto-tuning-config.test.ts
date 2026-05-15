// Task #2380 — sanity-test for konfigurerbare terskler.
import { describe, expect, it, beforeEach, afterAll } from "vitest";
import { db } from "../../db";
import { sql } from "drizzle-orm";
import {
  getFraudScoreThreshold,
  setFraudScoreThreshold,
  resolveDefaultParcelWeightGrams,
  setDefaultParcelWeightGrams,
  getAutoTuningSnapshot,
  _resetAutoTuningCache,
  FRAUD_SCORE_THRESHOLD_DEFAULT,
  SHIPPING_DEFAULT_WEIGHT_GRAMS_DEFAULT,
} from "../auto-tuning-config";
import { SYSTEM_SETTING_KEYS } from "@shared/schema/fronts";

async function deleteSetting(key: string) {
  await db.execute(sql`DELETE FROM system_settings WHERE key = ${key}`);
}

describe("auto-tuning-config", () => {
  beforeEach(async () => {
    _resetAutoTuningCache();
    await deleteSetting(SYSTEM_SETTING_KEYS.FRAUD_SCORE_THRESHOLD);
    await deleteSetting(SYSTEM_SETTING_KEYS.SHIPPING_DEFAULT_WEIGHT_GRAMS);
    delete process.env.SHIPPING_DEFAULT_WEIGHT_GRAMS;
  });

  afterAll(async () => {
    await deleteSetting(SYSTEM_SETTING_KEYS.FRAUD_SCORE_THRESHOLD);
    await deleteSetting(SYSTEM_SETTING_KEYS.SHIPPING_DEFAULT_WEIGHT_GRAMS);
  });

  it("returnerer default når ingen rad finnes", async () => {
    expect(await getFraudScoreThreshold()).toBe(FRAUD_SCORE_THRESHOLD_DEFAULT);
    expect(await resolveDefaultParcelWeightGrams()).toBe(SHIPPING_DEFAULT_WEIGHT_GRAMS_DEFAULT);
  });

  it("env-fallback for shipping når system_settings tom", async () => {
    process.env.SHIPPING_DEFAULT_WEIGHT_GRAMS = "750";
    _resetAutoTuningCache();
    expect(await resolveDefaultParcelWeightGrams()).toBe(750);
  });

  it("setter og leser fraud-threshold (system_settings overstyrer default)", async () => {
    const value = await setFraudScoreThreshold(45, "test@example.com");
    expect(value).toBe(45);
    expect(await getFraudScoreThreshold()).toBe(45);
  });

  it("setter og leser shipping-vekt (system_settings overstyrer env)", async () => {
    process.env.SHIPPING_DEFAULT_WEIGHT_GRAMS = "750";
    _resetAutoTuningCache();
    await setDefaultParcelWeightGrams(1200, "test@example.com");
    expect(await resolveDefaultParcelWeightGrams()).toBe(1200);
  });

  it("avviser fraud-threshold utenfor 0..100", async () => {
    await expect(setFraudScoreThreshold(-1)).rejects.toThrow();
    await expect(setFraudScoreThreshold(101)).rejects.toThrow();
  });

  it("avviser shipping-vekt 0 eller for stor", async () => {
    await expect(setDefaultParcelWeightGrams(0)).rejects.toThrow();
    await expect(setDefaultParcelWeightGrams(99999)).rejects.toThrow();
  });

  it("snapshot returnerer begge verdier", async () => {
    await setFraudScoreThreshold(40);
    await setDefaultParcelWeightGrams(800);
    const snap = await getAutoTuningSnapshot();
    expect(snap).toEqual({ fraudScoreThreshold: 40, shippingDefaultWeightGrams: 800 });
  });
});
