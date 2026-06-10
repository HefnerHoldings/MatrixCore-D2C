// Task #2248 — Tester for front-brand resolveren.
// Bruker node:test slik resten av server/-suiten gjør (kjøres av
// scripts/run-tests.sh via tsx).

import { test } from "node:test";
import assert from "node:assert/strict";

import { resolveFrontBrand, brandTokens, clearFrontBrandCache, FRONT_BRAND_FALLBACK } from "./front-brand";
import { db } from "../db";
import { fronts, systemSettings, emailSenderProfiles, SYSTEM_SETTING_KEYS } from "@shared/schema/fronts";
import { eq } from "drizzle-orm";

test("resolveFrontBrand → fallback when no front exists", async () => {
  clearFrontBrandCache();
  const brand = await resolveFrontBrand("00000000-0000-0000-0000-000000000000");
  assert.equal(brand.brandName, FRONT_BRAND_FALLBACK.brandName);
  assert.equal(brand.brandFromEmail, FRONT_BRAND_FALLBACK.brandFromEmail);
});

test("resolveFrontBrand → leser navn + domain fra fronts-raden", async () => {
  clearFrontBrandCache();
  const slug = `tb-${Date.now().toString(36)}`;
  const [created] = await db
    .insert(fronts)
    .values({ slug, name: "Brand Test AS", domain: "brand-test.example" })
    .returning();
  try {
    const brand = await resolveFrontBrand(created.id);
    assert.equal(brand.brandName, "Brand Test AS");
    assert.equal(brand.brandUrl, "https://brand-test.example");
    assert.equal(brand.frontId, created.id);
  } finally {
    await db.delete(fronts).where(eq(fronts.id, created.id));
    clearFrontBrandCache();
  }
});

test("resolveFrontBrand → bygger fromEmail fra emailSenderProfile", async () => {
  clearFrontBrandCache();
  const [profile] = await db
    .insert(emailSenderProfiles)
    .values({ name: "tb-profile", fromName: "Test Sender", fromEmail: "noreply@brand-test.example" })
    .returning();
  const slug = `tb2-${Date.now().toString(36)}`;
  const [created] = await db
    .insert(fronts)
    .values({ slug, name: "Brand Test 2", domain: null, emailSenderProfileId: profile.id })
    .returning();
  try {
    const brand = await resolveFrontBrand(created.id);
    assert.equal(brand.brandFromEmail, "Test Sender <noreply@brand-test.example>");
  } finally {
    await db.delete(fronts).where(eq(fronts.id, created.id));
    await db.delete(emailSenderProfiles).where(eq(emailSenderProfiles.id, profile.id));
    clearFrontBrandCache();
  }
});

test("resolveFrontBrand → faller tilbake på default-front fra system_settings", async () => {
  clearFrontBrandCache();
  const slug = `tb3-${Date.now().toString(36)}`;
  const [created] = await db
    .insert(fronts)
    .values({ slug, name: "Default Brand", domain: "default-brand.example" })
    .returning();
  // Lagre forrige default-id og pek på vår test-front.
  const [prev] = await db
    .select()
    .from(systemSettings)
    .where(eq(systemSettings.key, SYSTEM_SETTING_KEYS.DEFAULT_FRONT_ID))
    .limit(1);
  const prevValue = prev?.value ?? null;
  try {
    await db
      .insert(systemSettings)
      .values({ key: SYSTEM_SETTING_KEYS.DEFAULT_FRONT_ID, value: created.id as unknown as object })
      .onConflictDoUpdate({
        target: systemSettings.key,
        set: { value: created.id as unknown as object, updatedAt: new Date() },
      });
    clearFrontBrandCache();
    const brand = await resolveFrontBrand(null);
    assert.equal(brand.brandName, "Default Brand");
  } finally {
    if (prev) {
      await db
        .update(systemSettings)
        .set({ value: (prevValue ?? {}) as object })
        .where(eq(systemSettings.key, SYSTEM_SETTING_KEYS.DEFAULT_FRONT_ID));
    } else {
      await db.delete(systemSettings).where(eq(systemSettings.key, SYSTEM_SETTING_KEYS.DEFAULT_FRONT_ID));
    }
    await db.delete(fronts).where(eq(fronts.id, created.id));
    clearFrontBrandCache();
  }
});

test("brandTokens returnerer brandName/brandUrl/brandFromEmail", () => {
  const tokens = brandTokens(FRONT_BRAND_FALLBACK);
  assert.equal(tokens.brandName, "Ditt Produkt");
  assert.equal(tokens.brandUrl, "https://royaltan.no");
  assert.ok(tokens.brandFromEmail.includes("noreply@"));
});
