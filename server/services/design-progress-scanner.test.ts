// Task #774 — Pure-helper tester for design-progress-scanner.
// Dekker: HTML-parsing, idempotens i diff, status-pill-grenser,
// per-front-summering og kryss-front-aggregering.
import { test } from "node:test";
import { strict as assert } from "node:assert";
import {
  parseDesignSlots,
  diffScanResult,
  computeStatusPill,
  summarizeFrontProgress,
  aggregateOverallPercent,
  isAllowedScanUrl,
  buildScanUrl,
} from "./design-progress-scanner";
import {
  pickFrontsForSession,
  buildDesignerUrl,
} from "../routes/design-progress-admin";

test("parseDesignSlots: tom input → tom liste", () => {
  assert.deepEqual(parseDesignSlots(""), []);
  assert.deepEqual(parseDesignSlots("<html><body>Ingen slots</body></html>"), []);
});

test("parseDesignSlots: plukker slot + status + surface fra attributter", () => {
  const html = `
    <section data-design-slot="hero" data-design-status="configured" data-design-surface="block:hero"></section>
    <div data-design-slot="grid" data-design-status="placeholder" data-design-surface="page:home"></div>
    <div data-design-slot="footer" data-design-surface="block:footer"></div>
  `;
  const slots = parseDesignSlots(html);
  assert.equal(slots.length, 3);
  assert.deepEqual(slots[0], { surface: "block:hero", slotId: "hero", status: "configured" });
  assert.deepEqual(slots[1], { surface: "page:home", slotId: "grid", status: "placeholder" });
  // status mangler → defaulter til placeholder, surface fallback til slotId
  assert.deepEqual(slots[2], { surface: "block:footer", slotId: "footer", status: "placeholder" });
});

test("parseDesignSlots: dedup på (surface, slotId)", () => {
  const html = `
    <div data-design-slot="hero" data-design-surface="block:hero" data-design-status="configured"></div>
    <div data-design-slot="hero" data-design-surface="block:hero" data-design-status="placeholder"></div>
  `;
  const slots = parseDesignSlots(html);
  assert.equal(slots.length, 1);
  assert.equal(slots[0].status, "configured");
});

test("diffScanResult: idempotent — andre kjøring gir 0 endringer", () => {
  const parsed = [
    { surface: "block:hero", slotId: "hero", status: "configured" as const },
    { surface: "page:home", slotId: "grid", status: "placeholder" as const },
  ];
  const first = diffScanResult([], parsed);
  assert.equal(first.inserts.length, 2);
  assert.equal(first.updates.length, 0);

  const existing = parsed.map((p) => ({ ...p }));
  const second = diffScanResult(existing, parsed);
  assert.equal(second.inserts.length, 0);
  assert.equal(second.updates.length, 0);
  assert.equal(second.unchanged.length, 2);
});

test("diffScanResult: status endres → update, ikke insert", () => {
  const existing = [{ surface: "block:hero", slotId: "hero", status: "placeholder" as const }];
  const parsed = [{ surface: "block:hero", slotId: "hero", status: "configured" as const }];
  const out = diffScanResult(existing, parsed);
  assert.equal(out.inserts.length, 0);
  assert.equal(out.updates.length, 1);
  assert.equal(out.updates[0].status, "configured");
});

test("computeStatusPill: 90 % → ready, 50 % → needs-work, 49 % → empty-skin", () => {
  assert.equal(computeStatusPill(100), "ready");
  assert.equal(computeStatusPill(90), "ready");
  assert.equal(computeStatusPill(89), "needs-work");
  assert.equal(computeStatusPill(50), "needs-work");
  assert.equal(computeStatusPill(49), "empty-skin");
  assert.equal(computeStatusPill(0), "empty-skin");
});

test("summarizeFrontProgress: tom front → 0 %, empty-skin", () => {
  const s = summarizeFrontProgress("front-1", []);
  assert.equal(s.total, 0);
  assert.equal(s.configured, 0);
  assert.equal(s.percent, 0);
  assert.equal(s.pill, "empty-skin");
});

test("summarizeFrontProgress: 12/14 configured → 86 %, needs-work", () => {
  const rows = Array.from({ length: 14 }, (_, i) => ({
    surface: "block:hero",
    slotId: `slot-${i}`,
    status: (i < 12 ? "configured" : "placeholder") as "configured" | "placeholder",
  }));
  const s = summarizeFrontProgress("front-1", rows);
  assert.equal(s.total, 14);
  assert.equal(s.configured, 12);
  assert.equal(s.placeholder, 2);
  assert.equal(s.percent, 86);
  assert.equal(s.pill, "needs-work");
});

test("aggregateOverallPercent: vekter på faktisk slot-antall, ikke per-front-snitt", () => {
  // Front A: 10/10 (100 %), Front B: 0/100 (0 %).
  // Snitt-på-fronter ville gitt 50 %; vekt-på-slots gir 10/110 = 9 %.
  const summaries = [
    { total: 10, configured: 10 },
    { total: 100, configured: 0 },
  ];
  assert.equal(aggregateOverallPercent(summaries), 9);
});

test("aggregateOverallPercent: ingen slots i det hele tatt → 0", () => {
  assert.equal(aggregateOverallPercent([]), 0);
  assert.equal(aggregateOverallPercent([{ total: 0, configured: 0 }]), 0);
});

// ---------------------------------------------------------------------
// Access-control / per-front-scoping (admin-routes)
// ---------------------------------------------------------------------
test("pickFrontsForSession: superadmin (sessionFrontId=null) ser alle fronter", () => {
  const all = [{ id: "a" }, { id: "b" }, { id: "c" }];
  const out = pickFrontsForSession(all, null);
  assert.equal(out.length, 3);
});

test("pickFrontsForSession: front-scoped admin ser KUN egen front", () => {
  const all = [{ id: "a" }, { id: "b" }, { id: "c" }];
  const out = pickFrontsForSession(all, "b");
  assert.equal(out.length, 1);
  assert.equal(out[0].id, "b");
});

test("pickFrontsForSession: front-scoped admin med ukjent frontId → tom liste (nekt)", () => {
  const all = [{ id: "a" }, { id: "b" }];
  const out = pickFrontsForSession(all, "ikke-eksisterer");
  assert.equal(out.length, 0);
});

test("buildDesignerUrl: landing-surface peker på LandingsBygger med slug + slot", () => {
  const url = buildDesignerUrl("landing:black-friday", "hero", "kunde-1");
  assert.match(url, /^\/__mockup\/admin\/marked\/landinger\/black-friday/);
  assert.match(url, /front=kunde-1/);
  assert.match(url, /slot=hero/);
});

test("buildDesignerUrl: block-surface peker på ConversionConfigEditor", () => {
  const url = buildDesignerUrl("block:exit_intent", "exit_intent", "kunde-1");
  assert.match(url, /^\/__mockup\/admin\/nettbutikk\/konvertering/);
  assert.match(url, /surface=block%3Aexit_intent/);
});

test("buildDesignerUrl: encoder spesialtegn i slug, surface og slot trygt", () => {
  const url = buildDesignerUrl("block:hero", "slot/with space", "kunde med æøå");
  assert.doesNotMatch(url, / /); // ingen ufyltet whitespace
  assert.match(url, /slot=slot%2Fwith%20space/);
});

// ---------------------------------------------------------------------
// SSRF-vern (skanneren henter ekstern HTML)
// ---------------------------------------------------------------------
test("isAllowedScanUrl: lokal hello-front-base er alltid OK", () => {
  // localhost:5000 er default når HELLO_FRONT_URL ikke er satt.
  assert.equal(isAllowedScanUrl("http://localhost:5000?design=1"), true);
});

test("isAllowedScanUrl: literal IPv4 blokkeres (SSRF)", () => {
  assert.equal(isAllowedScanUrl("http://127.0.0.1/?design=1"), false);
  assert.equal(isAllowedScanUrl("http://192.168.1.1/?design=1"), false);
  assert.equal(isAllowedScanUrl("http://169.254.169.254/?design=1"), false);
  assert.equal(isAllowedScanUrl("https://10.0.0.5/?design=1"), false);
});

test("isAllowedScanUrl: literal IPv6 blokkeres", () => {
  assert.equal(isAllowedScanUrl("http://[::1]/?design=1"), false);
});

test("isAllowedScanUrl: .internal og .local-suffiks blokkeres", () => {
  assert.equal(isAllowedScanUrl("https://billing.internal/?design=1"), false);
  assert.equal(isAllowedScanUrl("https://printer.local/?design=1"), false);
});

test("isAllowedScanUrl: http:// utenfor lokal-base blokkeres (krever https)", () => {
  assert.equal(isAllowedScanUrl("http://kunde.example.no/?design=1"), false);
});

test("isAllowedScanUrl: https-host som IKKE er på allowlist blokkeres", () => {
  delete process.env.DESIGN_SCAN_ALLOWED_HOSTS;
  assert.equal(isAllowedScanUrl("https://kunde.example.no/?design=1"), false);
});

test("isAllowedScanUrl: https-host som ER på allowlist tillates", () => {
  process.env.DESIGN_SCAN_ALLOWED_HOSTS = "kunde.example.no, annenkunde.no";
  try {
    assert.equal(isAllowedScanUrl("https://kunde.example.no/?design=1"), true);
    assert.equal(isAllowedScanUrl("https://annenkunde.no/?design=1"), true);
    assert.equal(isAllowedScanUrl("https://evil.no/?design=1"), false);
  } finally {
    delete process.env.DESIGN_SCAN_ALLOWED_HOSTS;
  }
});

test("isAllowedScanUrl: ugyldig URL og non-http-scheme avvises", () => {
  assert.equal(isAllowedScanUrl("ikke en url"), false);
  assert.equal(isAllowedScanUrl("file:///etc/passwd"), false);
  assert.equal(isAllowedScanUrl("gopher://x/"), false);
});

test("buildScanUrl: front uten domain → lokal hello-front-base m/ design=1", () => {
  const url = buildScanUrl({ id: "x", slug: "x", domain: null });
  assert.ok(url.includes("design=1"));
  assert.ok(url.startsWith("http://localhost:5000") || url.startsWith(process.env.HELLO_FRONT_URL ?? "____"));
});

test("buildScanUrl: front med domain uten protokoll → https://", () => {
  const url = buildScanUrl({ id: "x", slug: "x", domain: "kunde.example.no" });
  assert.ok(url.startsWith("https://kunde.example.no"));
  assert.ok(url.includes("design=1"));
});
