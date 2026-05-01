// Task #480 — Unit-tester for invite-auth-matrisen.
// Validerer at front-eiere kan invitere til sine egne fronter,
// at de ikke kan utstede admin/superadmin-roller, og at de ikke kan
// referere fronter de ikke eier.
import { test } from "node:test";
import { strict as assert } from "node:assert";
import { checkInviteAuth } from "./admin-invites";

test("invite-auth: super-admin (*) får alltid lov", () => {
  assert.equal(checkInviteAuth({ scope: "*", role: "superadmin" }).ok, true);
  assert.equal(checkInviteAuth({ scope: "*", role: "admin" }).ok, true);
  assert.equal(
    checkInviteAuth({ scope: "*", role: "viewer", frontRoles: [{ frontId: "any" }] }).ok,
    true,
  );
});

test("invite-auth: front-eier kan invitere viewer/editor/marketer", () => {
  const scope = new Set(["front-1"]);
  for (const role of ["viewer", "editor", "marketer"]) {
    assert.equal(checkInviteAuth({ scope, role }).ok, true, `role=${role}`);
  }
});

test("invite-auth: front-eier kan IKKE utstede superadmin", () => {
  const scope = new Set(["front-1"]);
  const r = checkInviteAuth({ scope, role: "superadmin" });
  assert.equal(r.ok, false);
  if (!r.ok) assert.equal(r.reason, "role_not_allowed");
});

test("invite-auth: front-eier kan IKKE utstede admin", () => {
  const scope = new Set(["front-1"]);
  const r = checkInviteAuth({ scope, role: "admin" });
  assert.equal(r.ok, false);
  if (!r.ok) assert.equal(r.reason, "role_not_allowed");
});

test("invite-auth: front-eier kan tildele rolle til egen front", () => {
  const scope = new Set(["front-1", "front-2"]);
  const r = checkInviteAuth({
    scope,
    role: "viewer",
    frontRoles: [{ frontId: "front-1" }, { frontId: "front-2" }],
  });
  assert.equal(r.ok, true);
});

test("invite-auth: front-eier kan IKKE referere fremmede fronter", () => {
  const scope = new Set(["front-1"]);
  const r = checkInviteAuth({
    scope,
    role: "viewer",
    frontRoles: [{ frontId: "front-1" }, { frontId: "front-fremmed" }],
  });
  assert.equal(r.ok, false);
  if (!r.ok) {
    assert.equal(r.reason, "front_outside_scope");
    assert.equal(r.detail, "1");
  }
});

test("invite-auth: tom scope (ingen owner-roller) → tomt set, men aldri kalt fra requireInviter", () => {
  // Gitt at scope er Set, og ikke '*', og aldri tom (requireInviter blokkerer
  // før vi kommer hit), så tester vi her bare frontRoles-validering med tomt set.
  const scope = new Set<string>();
  const r = checkInviteAuth({ scope, role: "viewer", frontRoles: [{ frontId: "x" }] });
  assert.equal(r.ok, false);
  if (!r.ok) assert.equal(r.reason, "front_outside_scope");
});
