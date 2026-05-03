// Task #783 — Tester for Funksjons-bryter 2.0.
//
// Vi tester ren logikk (mode-evaluator + preset-katalog + katalog-defaults)
// uten å treffe en faktisk Postgres. CRUD-ene over `featureToggles` i
// service-laget feiler stille når DB ikke har tabellen, så `listToggles`
// returnerer da defaultene direkte fra katalog — som er nettopp det vi
// vil verifisere her.

import { test } from "node:test";
import { strict as assert } from "node:assert";
import {
  evaluateModeWithRow,
  evaluateToggle,
  invalidateFeatureToggleCache,
  listToggles,
  getAdminModuleCatalog,
  getAdminPageCatalog,
  getFeaturePresets,
  __test_only__,
} from "./feature-toggles";
import {
  ADMIN_MODULE_CATALOG,
} from "../../shared/feature-catalogs/admin-modules";
import {
  ADMIN_PAGE_CATALOG,
} from "../../shared/feature-catalogs/admin-pages";
import {
  FEATURE_PRESETS,
  getPresetById,
} from "../../shared/feature-catalogs/presets";
import {
  FEATURE_TOGGLE_MODES,
  FEATURE_TOGGLE_SCOPES,
} from "../../shared/schema/feature-toggles";

const { deterministicHashPercent, defaultModeForKey } = __test_only__;

test("FEATURE_TOGGLE_SCOPES inneholder forventede scopes", () => {
  assert.deepEqual(
    [...FEATURE_TOGGLE_SCOPES].sort(),
    ["admin_module", "admin_page", "front", "platform"],
  );
});

test("FEATURE_TOGGLE_MODES dekker on/off/rollout/test", () => {
  assert.deepEqual([...FEATURE_TOGGLE_MODES].sort(), ["off", "on", "rollout", "test"]);
});

test("ADMIN_MODULE_CATALOG inneholder hub:lojalitet og hub:partner med default off", () => {
  const loy = ADMIN_MODULE_CATALOG.find((m) => m.key === "hub:lojalitet");
  const par = ADMIN_MODULE_CATALOG.find((m) => m.key === "hub:partner");
  assert.ok(loy && par, "lojalitet/partner mangler");
  assert.equal(loy!.defaultEnabled, false);
  assert.equal(par!.defaultEnabled, false);
});

test("ADMIN_PAGE_CATALOG har minimum 5 sider og alle starter med 'page:'", () => {
  assert.ok(ADMIN_PAGE_CATALOG.length >= 5);
  for (const p of ADMIN_PAGE_CATALOG) {
    assert.match(p.key, /^page:/);
    assert.equal(typeof p.defaultEnabled, "boolean");
  }
});

test("FEATURE_PRESETS — alle 5 forventede presets eksisterer", () => {
  for (const id of [
    "royal_tan_standard",
    "ren_engangs_dtc",
    "b2b_faktura",
    "pilot_test_merke",
    "vedlikeholds_modus",
  ]) {
    assert.ok(getPresetById(id), `preset ${id} mangler`);
  }
  assert.equal(FEATURE_PRESETS.length, 5);
});

test("evaluateModeWithRow — mode=on og mode=off er deterministiske", () => {
  const on = evaluateModeWithRow(
    { mode: "on", rolloutPercent: 0, testUserIds: [], testCustomerIds: [], targetSegments: [] },
    "off",
    "k",
    {},
  );
  const off = evaluateModeWithRow(
    { mode: "off", rolloutPercent: 100, testUserIds: [], testCustomerIds: [], targetSegments: [] },
    "on",
    "k",
    {},
  );
  assert.equal(on.enabled, true);
  assert.equal(off.enabled, false);
});

test("evaluateModeWithRow — mode=test krever match mot testUserIds/testCustomerIds", () => {
  const row = {
    mode: "test" as const,
    rolloutPercent: 0,
    testUserIds: ["user-1"],
    testCustomerIds: ["cust-9"],
    targetSegments: [],
  };
  assert.equal(evaluateModeWithRow(row, "off", "k", { userId: "user-1" }).enabled, true);
  assert.equal(evaluateModeWithRow(row, "off", "k", { customerId: "cust-9" }).enabled, true);
  assert.equal(evaluateModeWithRow(row, "off", "k", { userId: "noone" }).enabled, false);
  assert.equal(evaluateModeWithRow(row, "off", "k", {}).enabled, false);
});

test("evaluateModeWithRow — mode=rollout er deterministisk per visitor+key", () => {
  const row = {
    mode: "rollout" as const,
    rolloutPercent: 50,
    testUserIds: [],
    testCustomerIds: [],
    targetSegments: [],
  };
  // To kall med samme visitor må gi samme resultat.
  const a = evaluateModeWithRow(row, "off", "feat", { visitorId: "v-123" });
  const b = evaluateModeWithRow(row, "off", "feat", { visitorId: "v-123" });
  assert.equal(a.enabled, b.enabled);
  // 0% gir alltid av; 100% gir alltid på.
  const allOff = evaluateModeWithRow({ ...row, rolloutPercent: 0 }, "off", "feat", {
    visitorId: "v-1",
  });
  const allOn = evaluateModeWithRow({ ...row, rolloutPercent: 100 }, "off", "feat", {
    visitorId: "v-1",
  });
  assert.equal(allOff.enabled, false);
  assert.equal(allOn.enabled, true);
});

test("rollout-fordeling — ~50% av 1000 visitorer ender innenfor", () => {
  const row = {
    mode: "rollout" as const,
    rolloutPercent: 50,
    testUserIds: [],
    testCustomerIds: [],
    targetSegments: [],
  };
  let on = 0;
  for (let i = 0; i < 1000; i++) {
    const r = evaluateModeWithRow(row, "off", "feat", { visitorId: `v-${i}` });
    if (r.enabled) on += 1;
  }
  // Tillat romslig avvik (40-60%) — sha1 er flat nok til at 1000 sample gir
  // god konvergens, men vi vil ikke ha en flaky test.
  assert.ok(on > 400 && on < 600, `forventet ca 500, fikk ${on}`);
});

test("rollout — target_segments filtrerer bort besøkende uten match", () => {
  const row = {
    mode: "rollout" as const,
    rolloutPercent: 100,
    testUserIds: [],
    testCustomerIds: [],
    targetSegments: ["mobile"],
  };
  const inSeg = evaluateModeWithRow(row, "off", "f", {
    visitorId: "x",
    segments: ["mobile"],
  });
  const outSeg = evaluateModeWithRow(row, "off", "f", {
    visitorId: "x",
    segments: ["desktop"],
  });
  assert.equal(inSeg.enabled, true);
  assert.equal(outSeg.enabled, false);
});

test("superadmin bypasser av/test/rollout", () => {
  for (const mode of ["off", "test", "rollout"] as const) {
    const r = evaluateModeWithRow(
      {
        mode,
        rolloutPercent: 0,
        testUserIds: [],
        testCustomerIds: [],
        targetSegments: [],
      },
      "off",
      "f",
      { isSuperAdmin: true },
    );
    assert.equal(r.enabled, true, `superadmin skulle se ${mode}`);
  }
});

test("deterministicHashPercent gir alltid 0-99", () => {
  for (const seed of ["a", "b", "feat::v-1", "feat::v-1234567890"]) {
    const v = deterministicHashPercent(seed);
    assert.ok(v >= 0 && v < 100, `${seed} → ${v}`);
  }
});

test("defaultModeForKey reflekterer katalog-defaultene", () => {
  assert.equal(defaultModeForKey("admin_module", "hub:matrix-core"), "on");
  assert.equal(defaultModeForKey("admin_module", "hub:lojalitet"), "off");
  assert.equal(defaultModeForKey("admin_page", "page:bestilling-prognose"), "off");
});

test("listToggles — uten DB-tabell returnerer katalog-defaults for admin_module", async () => {
  invalidateFeatureToggleCache();
  const rows = await listToggles("admin_module", null);
  assert.equal(rows.length, getAdminModuleCatalog().length);
  for (const r of rows) {
    // Når tabellen ikke har rader (eller ikke finnes) er source=default
    // og mode skal matche katalog-defaulten.
    assert.equal(r.source, "default");
  }
});

test("listToggles — admin_page returnerer alle katalog-radene", async () => {
  invalidateFeatureToggleCache();
  const rows = await listToggles("admin_page", null);
  assert.equal(rows.length, getAdminPageCatalog().length);
  for (const r of rows) {
    assert.equal(r.scope, "admin_page");
    assert.equal(r.source, "default");
  }
});

test("evaluateToggle — admin_module uten override gir default-on for hub:matrix-core", async () => {
  invalidateFeatureToggleCache();
  const r = await evaluateToggle("admin_module", null, "hub:matrix-core");
  assert.equal(r.enabled, true);
  assert.equal(r.source, "default");
});

test("evaluateToggle — admin_page uten override gir default-off for page:designer", async () => {
  invalidateFeatureToggleCache();
  const r = await evaluateToggle("admin_page", null, "page:designer");
  assert.equal(r.enabled, false);
});

test("preset-toggles bruker bare gyldige scopes og modes", () => {
  const validScopes = new Set(FEATURE_TOGGLE_SCOPES);
  const validModes = new Set(FEATURE_TOGGLE_MODES);
  for (const p of getFeaturePresets()) {
    assert.ok(p.toggles.length > 0, `preset ${p.id} har ingen toggles`);
    for (const t of p.toggles) {
      assert.ok(validScopes.has(t.scope), `${p.id}: ugyldig scope ${t.scope}`);
      assert.ok(validModes.has(t.mode), `${p.id}: ugyldig mode ${t.mode}`);
    }
  }
});
