// Task #632 — Tester for `pollAllShipmentTracking()` (Task #615 + #631).
//
// Tracking-polleren henter shipments + retur-pakker, kaller PostNord/
// Bring via `shippingService.getTracking`, normaliserer events og
// dedupliserer på `(subjectType, subjectId, rawId)`. Hvis ikke noe av
// dette dekkes av tester vil regresjoner først merkes når kunder ikke
// får riktig sporings-tidslinje — eller verre: når retur-saker aldri
// trigger refusjon fordi `delivered`-eventet ikke endte opp som
// `status='received'` på `withdrawal_requests`.
//
// Dekker:
//   (a) første poll på shipment skriver alle events til
//       `shipment_tracking_events` og speiler dem til `shipments.events`
//   (b) andre poll med samme rawId → 0 nye rader (dedup virker både i
//       JSONB-listen og i den normaliserte tabellen)
//   (c) `delivered`-event på en withdrawal setter `status='received'`
//       + `receivedAt` (med carrierState/carrierUpdatedAt oppdatert)
//   (d) første event på en pending withdrawal (uten 'delivered') setter
//       `status='in_transit'` (kunden har skannet inn pakka)
//
// Strategi: monkey-patcher `shippingService.getTracking` per test til å
// returnere fixturen vi vil teste mot. `shippingService` er en delt
// modul-objekt-singleton, så override på property-nivå plukkes opp av
// `tracking-poller`. Email-trigget i polleren (Task #631) er wrappet i
// try/catch og logger bare warning når orderId-en ikke finnes som
// reell `orders`-rad — vi bruker et tilfeldig orderId så
// `sendOrderEmail` kort-slutter på "order not found" uten å crashe
// testen.

import { test as nodeTest, before as nodeBefore, after as nodeAfter, afterEach as nodeAfterEach } from "node:test";
import { strict as assert } from "node:assert";
import { eq, and } from "drizzle-orm";
import { db } from "../../db";
import {
  shipments, withdrawalRequests, shipmentTrackingEvents,
} from "@shared/schema";
import { shippingService, type CarrierId, type TrackingResponse } from "../shipping";
import { pollAllShipmentTracking } from "./tracking-poller";

// ---------------------------------------------------------------------------
// DB-availability guard (samme mønster som vipps-reconcile.test.ts)
// ---------------------------------------------------------------------------
// Filen kjører ekte INSERT/UPDATE mot Postgres. For å holde
// `scripts/run-tests.sh` grønn også i miljøer uten DB skipper vi alle
// hooks + tester når `DATABASE_URL` mangler.
const SKIP_REASON: string | null = process.env.DATABASE_URL
  ? null
  : "DATABASE_URL er ikke satt — hopper over tracking-poller-tester (krever Postgres).";

type TestBody = (t: unknown) => unknown | Promise<unknown>;
type HookBody = () => unknown | Promise<unknown>;

function test(name: string, fn: TestBody): void {
  if (SKIP_REASON) {
    nodeTest(name, { skip: SKIP_REASON }, fn as never);
    return;
  }
  nodeTest(name, fn as never);
}

function before(fn: HookBody): void {
  if (SKIP_REASON) return;
  nodeBefore(fn);
}

function after(fn: HookBody): void {
  if (SKIP_REASON) return;
  nodeAfter(fn);
}

function afterEach(fn: HookBody): void {
  if (SKIP_REASON) return;
  nodeAfterEach(fn);
}

// ---------------------------------------------------------------------------
// Run-isolasjon
// ---------------------------------------------------------------------------
// Unik prefix per testkjøring slik at parallelle/etterfølgende kjøringer
// aldri kolliderer på UNIQUE-constraints (`shipments_partner_ref_uq`,
// `shipment_tracking_events_dedup_uq`) og slik at vi kan rydde presist
// etterpå. tracking-poller plukker opp ALLE shipments med
// status in ('shipped','picking') — vi filtrerer derfor kandidatene i
// assertene på subjectId, ikke globalt antall rader.
const RUN_TAG = `t632-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

// ---------------------------------------------------------------------------
// shippingService.getTracking-stub
// ---------------------------------------------------------------------------
// Per-trackingNumber mock. Tester setter responsen før de kaller
// `pollAllShipmentTracking()`. Ukjente tracking-numre (f.eks. fra rader
// igjen etter andre tester eller seed-data) gir tom event-liste så
// polleren behandler dem som no-op.
const trackingMocks = new Map<string, TrackingResponse>();
const originalGetTracking = shippingService.getTracking;

before(async () => {
  shippingService.getTracking = async (carrier: CarrierId, trackingNumber: string) => {
    const m = trackingMocks.get(trackingNumber);
    if (m) return m;
    return {
      carrier,
      trackingNumber,
      trackingUrl: "",
      status: "unknown",
      events: [],
      isStub: true,
    } satisfies TrackingResponse;
  };
});

after(async () => {
  shippingService.getTracking = originalGetTracking;
  trackingMocks.clear();
});

// MERK: vi kaller bevisst IKKE `pool.end()` her. Test-runneren kjører
// alle test-filer i samme node-prosess (`npx tsx --test <files…>`); å
// lukke poolen ville ødelagt påfølgende DB-tester.

// ---------------------------------------------------------------------------
// Fixture-hjelpere
// ---------------------------------------------------------------------------

interface ShipmentFixture {
  kind: "shipment";
  id: string;
  trackingNumber: string;
}
interface WithdrawalFixture {
  kind: "withdrawal";
  id: string;
  trackingNumber: string;
}
type Fixture = ShipmentFixture | WithdrawalFixture;

const createdFixtures: Fixture[] = [];

afterEach(async () => {
  while (createdFixtures.length > 0) {
    const fx = createdFixtures.pop();
    if (!fx) continue;
    try {
      await db.delete(shipmentTrackingEvents).where(and(
        eq(shipmentTrackingEvents.subjectType, fx.kind),
        eq(shipmentTrackingEvents.subjectId, fx.id),
      ));
      if (fx.kind === "shipment") {
        await db.delete(shipments).where(eq(shipments.id, fx.id));
      } else {
        await db.delete(withdrawalRequests).where(eq(withdrawalRequests.id, fx.id));
      }
      trackingMocks.delete(fx.trackingNumber);
    } catch { /* best-effort cleanup */ }
  }
});

async function setupShipment(label: string, opts: { status?: "shipped" | "picking" } = {}): Promise<ShipmentFixture> {
  const trackingNumber = `tn_${RUN_TAG}_${label}`;
  // orderId trenger ikke peke på en ekte ordre — det er ingen FK, og
  // `sendOrderEmail` kortsluttes på "order not found" via try/catch.
  const orderId = `ord_${RUN_TAG}_${label}`;
  const [row] = await db.insert(shipments).values({
    orderId,
    status: opts.status ?? "shipped",
    carrier: "postnord",
    trackingNumber,
    // providerRef må være unik per partner — vi setter en unik verdi
    // for å unngå kollisjon på `shipments_partner_ref_uq` selv når
    // partnerId er NULL.
    providerRef: `pr_${RUN_TAG}_${label}`,
  }).returning({ id: shipments.id });
  const fx: ShipmentFixture = { kind: "shipment", id: row.id, trackingNumber };
  createdFixtures.push(fx);
  return fx;
}

async function setupWithdrawal(label: string, status: "pending" | "approved" | "in_transit"): Promise<WithdrawalFixture> {
  const trackingNumber = `tn_${RUN_TAG}_${label}`;
  const orderId = `ord_${RUN_TAG}_${label}`;
  const [row] = await db.insert(withdrawalRequests).values({
    orderId,
    status,
    carrier: "bring",
    trackingNumber,
  }).returning({ id: withdrawalRequests.id });
  const fx: WithdrawalFixture = { kind: "withdrawal", id: row.id, trackingNumber };
  createdFixtures.push(fx);
  return fx;
}

async function listEvents(kind: "shipment" | "withdrawal", id: string) {
  return await db.select().from(shipmentTrackingEvents).where(and(
    eq(shipmentTrackingEvents.subjectType, kind),
    eq(shipmentTrackingEvents.subjectId, id),
  ));
}

async function getShipment(id: string) {
  const [row] = await db.select().from(shipments).where(eq(shipments.id, id));
  return row;
}

async function getWithdrawal(id: string) {
  const [row] = await db.select().from(withdrawalRequests).where(eq(withdrawalRequests.id, id));
  return row;
}

// ---------------------------------------------------------------------------
// (a) Første poll skriver events til normalisert tabell + JSONB-mirror
// ---------------------------------------------------------------------------

test("poll: shipment — første poll inserter events i shipment_tracking_events + speiles til shipments.events", async () => {
  const fx = await setupShipment("ins");
  trackingMocks.set(fx.trackingNumber, {
    carrier: "postnord",
    trackingNumber: fx.trackingNumber,
    trackingUrl: `https://tracking.example/${fx.trackingNumber}`,
    status: "in_transit",
    isStub: false,
    events: [
      { type: "label_issued", occurredAt: "2026-05-01T08:00:00Z", location: "Oslo", description: "Etikett opprettet", rawId: "evt-1" },
      { type: "in_transit",   occurredAt: "2026-05-01T12:00:00Z", location: "Oslo", description: "Sortert",          rawId: "evt-2" },
    ],
  });

  await pollAllShipmentTracking();

  const events = await listEvents("shipment", fx.id);
  assert.equal(events.length, 2, "begge events skal være persistert i shipment_tracking_events");
  const types = events.map((e) => e.type).sort();
  assert.deepEqual(types, ["in_transit", "label_issued"]);
  // Carrier mirroring + occurred_at-konvertering må ha lagret korrekte felter.
  const labelIssued = events.find((e) => e.type === "label_issued")!;
  assert.equal(labelIssued.carrier, "postnord");
  assert.equal(labelIssued.location, "Oslo");
  assert.equal(labelIssued.description, "Etikett opprettet");
  assert.equal(labelIssued.rawId, "evt-1");

  const ship = await getShipment(fx.id);
  const jsonbEvents = (ship?.events as Array<{ rawId?: string; type: string }>) ?? [];
  assert.equal(jsonbEvents.length, 2, "shipments.events JSONB skal også inneholde de 2 eventene (back-compat)");
  const jsonRawIds = jsonbEvents.map((e) => e.rawId).sort();
  assert.deepEqual(jsonRawIds, ["evt-1", "evt-2"]);
});

// ---------------------------------------------------------------------------
// (b) Andre poll med samme rawId → 0 nye rader (dedup virker)
// ---------------------------------------------------------------------------

test("poll: shipment — andre poll med samme rawId gir 0 nye rader (dedup på (subjectType, subjectId, rawId))", async () => {
  const fx = await setupShipment("dedup");
  trackingMocks.set(fx.trackingNumber, {
    carrier: "postnord",
    trackingNumber: fx.trackingNumber,
    trackingUrl: "",
    status: "in_transit",
    isStub: false,
    events: [
      { type: "in_transit", occurredAt: "2026-05-02T10:00:00Z", location: "Oslo", description: "Sortert", rawId: "evt-A" },
      { type: "in_transit", occurredAt: "2026-05-02T14:00:00Z", location: "Bergen", description: "Sortert", rawId: "evt-B" },
    ],
  });

  await pollAllShipmentTracking();
  const afterFirst = await listEvents("shipment", fx.id);
  assert.equal(afterFirst.length, 2, "første poll skriver 2 events");

  // Samme respons igjen — ingen nye rader skal opprettes.
  await pollAllShipmentTracking();
  const afterSecond = await listEvents("shipment", fx.id);
  assert.equal(afterSecond.length, 2, "andre poll må ikke duplisere events (dedup på rawId)");

  const ship = await getShipment(fx.id);
  const jsonbEvents = (ship?.events as Array<unknown>) ?? [];
  assert.equal(jsonbEvents.length, 2, "shipments.events JSONB skal også fortsatt være 2 (in-memory dedup)");
});

// ---------------------------------------------------------------------------
// (c) `delivered`-event på withdrawal → status='received' + receivedAt
// ---------------------------------------------------------------------------

test("poll: withdrawal — 'delivered'-event setter status='received' + receivedAt", async () => {
  // Starter som 'approved' (admin har godkjent retur, kunde har sendt
  // pakka). Når den ankommer lager skal polleren markere den som
  // 'received' så Returbehandling kan trigge refusjon.
  const fx = await setupWithdrawal("delivered", "approved");
  trackingMocks.set(fx.trackingNumber, {
    carrier: "bring",
    trackingNumber: fx.trackingNumber,
    trackingUrl: "",
    status: "delivered",
    isStub: false,
    events: [
      { type: "in_transit", occurredAt: "2026-05-03T09:00:00Z", location: "Oslo", description: "Innlevert" },
      { type: "delivered",  occurredAt: "2026-05-03T15:30:00Z", location: "Lager", description: "Levert til mottaker" },
    ],
  });

  await pollAllShipmentTracking();

  const wd = await getWithdrawal(fx.id);
  assert.equal(wd?.status, "received", "delivered-event på retur skal sette status='received'");
  assert.ok(wd?.receivedAt instanceof Date, "receivedAt må settes når retur ankommer lager");
  // carrierState + carrierUpdatedAt skal være speilet fra siste event.
  assert.equal(wd?.carrierState, "Levert til mottaker");
  assert.ok(wd?.carrierUpdatedAt instanceof Date);

  const events = await listEvents("withdrawal", fx.id);
  assert.equal(events.length, 2, "begge events skal lagres på withdrawal-en");
  // Bring sender ikke rawId pr. event → polleren bygger fingerprint.
  for (const ev of events) {
    assert.match(ev.rawId ?? "", /^fp_[0-9a-f]{24}$/, "withdrawal-events uten carrier-rawId skal få fingerprint");
  }
});

// ---------------------------------------------------------------------------
// (d) Første event på pending withdrawal → status='in_transit'
// ---------------------------------------------------------------------------

test("poll: withdrawal — første event (uten 'delivered') på pending retur setter status='in_transit'", async () => {
  // Kunden har akkurat skannet inn pakka — ingen delivered-event enda,
  // men carrier rapporterer en hendelse. Polleren skal flytte raden fra
  // 'pending' (eller 'approved') til 'in_transit' så admin ser at den
  // er underveis.
  const fx = await setupWithdrawal("intransit", "pending");
  trackingMocks.set(fx.trackingNumber, {
    carrier: "bring",
    trackingNumber: fx.trackingNumber,
    trackingUrl: "",
    status: "in_transit",
    isStub: false,
    events: [
      { type: "pickup",     occurredAt: "2026-05-04T08:00:00Z", location: "Oslo", description: "Innlevert i Posten-butikk" },
      { type: "in_transit", occurredAt: "2026-05-04T11:00:00Z", location: "Oslo", description: "Sortert ved terminal" },
    ],
  });

  await pollAllShipmentTracking();

  const wd = await getWithdrawal(fx.id);
  assert.equal(wd?.status, "in_transit",
    "pending retur med første ikke-delivered event skal flyttes til 'in_transit'");
  assert.equal(wd?.receivedAt, null,
    "uten delivered-event skal receivedAt fortsatt være null");
  assert.equal(wd?.carrierState, "Sortert ved terminal",
    "carrierState skal være speilet fra siste event i tid");
  assert.ok(wd?.carrierUpdatedAt instanceof Date);

  const events = await listEvents("withdrawal", fx.id);
  assert.equal(events.length, 2, "begge events skal være persistert");

  // Andre poll: ingen nye events skal skrives, og status skal ikke
  // regrediere fra 'in_transit'.
  await pollAllShipmentTracking();
  const eventsAfter = await listEvents("withdrawal", fx.id);
  assert.equal(eventsAfter.length, 2, "dedup må gjelde også for withdrawal-events");
  const wdAfter = await getWithdrawal(fx.id);
  assert.equal(wdAfter?.status, "in_transit",
    "andre poll må ikke endre 'in_transit' tilbake til noe annet");
});

