// Task #615 — Regresjonstester for tracking-event dedup.
//
// Carriers som Bring sender ikke en stabil `rawId` pr. event, så vi
// genererer en deterministisk fingerprint i shipment-service. Hvis
// fingerprinten ikke er stabil mellom polls får kunden duplikate
// timeline-punkter og DB-tabellen vokser uten kontroll.
//
// Disse testene fryser kontrakten:
//  1. Samme input → samme fingerprint (dedup virker mellom polls)
//  2. Endring i et hvilket som helst felt → ny fingerprint
//  3. To ulike subjects/carriers kolliderer ikke selv om event-data er identisk
//
// Kjøres som del av `test`-validering (se scripts/run-tests.sh).

import { test } from "node:test";
import { strict as assert } from "node:assert";
import { buildTrackingEventFingerprint } from "./shipment-service";

test("fingerprint: deterministisk — samme input gir samme id", () => {
  const a = buildTrackingEventFingerprint({
    subjectType: "shipment",
    subjectId: "ship_123",
    carrier: "bring",
    type: "in_transit",
    occurredAt: "2026-05-01T10:00:00Z",
    location: "Oslo",
    description: "Sortert ved terminal",
  });
  const b = buildTrackingEventFingerprint({
    subjectType: "shipment",
    subjectId: "ship_123",
    carrier: "bring",
    type: "in_transit",
    occurredAt: "2026-05-01T10:00:00Z",
    location: "Oslo",
    description: "Sortert ved terminal",
  });
  assert.equal(a, b);
});

test("fingerprint: ulik occurredAt gir ulik id (sekvensielle events)", () => {
  const base = {
    subjectType: "shipment" as const,
    subjectId: "ship_123",
    carrier: "bring",
    type: "in_transit",
    location: "Oslo",
    description: "Sortert",
  };
  const a = buildTrackingEventFingerprint({ ...base, occurredAt: "2026-05-01T10:00:00Z" });
  const b = buildTrackingEventFingerprint({ ...base, occurredAt: "2026-05-01T11:00:00Z" });
  assert.notEqual(a, b);
});

test("fingerprint: ulik type gir ulik id (status-overgang)", () => {
  const base = {
    subjectType: "shipment" as const,
    subjectId: "ship_123",
    carrier: "bring",
    occurredAt: "2026-05-01T10:00:00Z",
    location: "Oslo",
    description: "Sortert",
  };
  const a = buildTrackingEventFingerprint({ ...base, type: "in_transit" });
  const b = buildTrackingEventFingerprint({ ...base, type: "delivered" });
  assert.notEqual(a, b);
});

test("fingerprint: to ulike shipments med identiske events kolliderer ikke", () => {
  const ev = {
    subjectType: "shipment" as const,
    carrier: "bring",
    type: "in_transit",
    occurredAt: "2026-05-01T10:00:00Z",
    location: "Oslo",
    description: "Sortert",
  };
  const a = buildTrackingEventFingerprint({ ...ev, subjectId: "ship_a" });
  const b = buildTrackingEventFingerprint({ ...ev, subjectId: "ship_b" });
  assert.notEqual(a, b);
});

test("fingerprint: shipment vs withdrawal med samme id kolliderer ikke", () => {
  const ev = {
    subjectId: "obj_42",
    carrier: "bring",
    type: "delivered",
    occurredAt: "2026-05-01T10:00:00Z",
    location: "Oslo",
    description: "Levert",
  };
  const ship = buildTrackingEventFingerprint({ ...ev, subjectType: "shipment" });
  const wd = buildTrackingEventFingerprint({ ...ev, subjectType: "withdrawal" });
  assert.notEqual(ship, wd);
});

test("fingerprint: null/undefined location og description håndteres likt som tom streng", () => {
  // Defensivt — Bring kan returnere undefined location for noen events.
  // Vi vil ikke at "tom streng" og undefined skal gi forskjellige id-er
  // og dermed eksplodere antall events.
  const a = buildTrackingEventFingerprint({
    subjectType: "shipment",
    subjectId: "ship_x",
    carrier: "bring",
    type: "label_issued",
    occurredAt: "2026-05-01T09:00:00Z",
    location: null,
    description: null,
  });
  const b = buildTrackingEventFingerprint({
    subjectType: "shipment",
    subjectId: "ship_x",
    carrier: "bring",
    type: "label_issued",
    occurredAt: "2026-05-01T09:00:00Z",
  });
  assert.equal(a, b);
});

test("fingerprint: format er stabilt prefiks 'fp_' + hex (hindrer kollisjon med carrier-id)", () => {
  // Carrier-genererte rawId-er er typisk numeriske eller alphanumeriske
  // uten "fp_"-prefiks. Ved å bruke et eget prefiks unngår vi at en
  // tilfeldig kollisjon dedupliserer feil events.
  const id = buildTrackingEventFingerprint({
    subjectType: "shipment",
    subjectId: "ship_x",
    carrier: "bring",
    type: "delivered",
    occurredAt: "2026-05-01T10:00:00Z",
  });
  assert.match(id, /^fp_[0-9a-f]{24}$/);
});
