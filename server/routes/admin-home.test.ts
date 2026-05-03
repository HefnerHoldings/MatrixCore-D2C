// Task #819 — enhetstester for hjemskjerm-rolle-gating, widget-sanitering
// og default-layout per rolle. Dekker reviewer-kravene om rolle-isolasjon
// og layout-CRUD-authz uten å kreve full Express-stack.
import { test } from "node:test";
import { strict as assert } from "node:assert";
import { canEditHomeLayout, sanitizeWidgets } from "./admin-home";
import {
  ADMIN_HOME_WIDGETS,
  DEFAULT_HOME_LAYOUTS,
  defaultLayoutForRole,
  widgetsForRole,
} from "../../shared/feature-catalogs/admin-home-widgets";

test("canEditHomeLayout: kun superadmin og admin har lov", () => {
  assert.equal(canEditHomeLayout("superadmin"), true);
  assert.equal(canEditHomeLayout("admin"), true);
  assert.equal(canEditHomeLayout("editor"), false);
  assert.equal(canEditHomeLayout("marketer"), false);
  assert.equal(canEditHomeLayout("viewer"), false);
  assert.equal(canEditHomeLayout(undefined), false);
  assert.equal(canEditHomeLayout(null), false);
  assert.equal(canEditHomeLayout(""), false);
});

test("sanitizeWidgets: ikke-array → tom liste", () => {
  assert.deepEqual(sanitizeWidgets("admin", null), []);
  assert.deepEqual(sanitizeWidgets("admin", "kpi-orders"), []);
  assert.deepEqual(sanitizeWidgets("admin", { foo: "bar" }), []);
});

test("sanitizeWidgets: filtrerer bort widgets som ikke er tillatt for rollen", () => {
  // viewer skal aldri få widgets som krever admin-rolle (f.eks. kassen-helse)
  const adminOnly = ADMIN_HOME_WIDGETS.find(
    (w) => !w.roles.includes("viewer") && w.roles.includes("admin"),
  );
  assert.ok(adminOnly, "forventer minst én admin-only widget i katalogen");
  const cleaned = sanitizeWidgets("viewer", [adminOnly!.key, "garbage-key"]);
  assert.equal(cleaned.includes(adminOnly!.key), false);
  assert.equal(cleaned.includes("garbage-key" as never), false);
});

test("sanitizeWidgets: dedupliserer og bevarer rekkefølge for tillatte keys", () => {
  const adminWidgets = widgetsForRole("admin");
  assert.ok(adminWidgets.length >= 2, "trenger minst 2 admin-widgets");
  const a = adminWidgets[0].key;
  const b = adminWidgets[1].key;
  const cleaned = sanitizeWidgets("admin", [a, b, a, "ukjent-widget", b]);
  assert.deepEqual(cleaned, [a, b]);
});

test("widgetsForRole: hver rolle får kun widgets der rollen er listet", () => {
  for (const role of ["superadmin", "admin", "editor", "marketer", "viewer"] as const) {
    for (const w of widgetsForRole(role)) {
      assert.equal(
        w.roles.includes(role),
        true,
        `widget ${w.key} skal inneholde rolle ${role} i tillatt-listen`,
      );
    }
  }
});

test("DEFAULT_HOME_LAYOUTS: kun lovlige widget-keys per rolle", () => {
  for (const role of ["superadmin", "admin", "editor", "marketer", "viewer"] as const) {
    const allowed = new Set(widgetsForRole(role).map((w) => w.key));
    for (const key of DEFAULT_HOME_LAYOUTS[role]) {
      assert.equal(allowed.has(key), true, `default for ${role} har ulovlig widget ${key}`);
    }
  }
});

test("defaultLayoutForRole: produserer minst én widget per rolle", () => {
  for (const role of ["superadmin", "admin", "editor", "marketer", "viewer"] as const) {
    const layout = defaultLayoutForRole(role);
    assert.ok(layout.length > 0, `default-layout for ${role} skal ikke være tom`);
  }
});

test("defaultLayoutForRole: editor får ikke superadmin-widgets", () => {
  const editorLayout = defaultLayoutForRole("editor");
  const superadminOnly = ADMIN_HOME_WIDGETS.filter(
    (w) => w.roles.length === 1 && w.roles[0] === "superadmin",
  );
  for (const w of superadminOnly) {
    assert.equal(
      editorLayout.includes(w.key),
      false,
      `editor-layout skal ikke ha superadmin-only widget ${w.key}`,
    );
  }
});
