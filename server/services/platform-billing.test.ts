// Task #2248 — Tester for platform-billing aggregator + idempotens + tenant.

import { test } from "node:test";
import assert from "node:assert/strict";

import {
  ensurePlatformBillingTables,
  buildLines,
  generateKid,
  createInvoiceForPeriod,
  previousMonthRange,
  listInvoices,
  getInvoiceWithLines,
  type UsageSnapshot,
  type PlatformBillingConfig,
} from "./platform-billing";
import { db } from "../db";
import { sql } from "drizzle-orm";

const baseConfig: PlatformBillingConfig = {
  basePlanCode: "enterprise",
  basePlanName: "MatrixCore Enterprise-plan",
  basePlanPriceOre: 1_840_000,
  vatRate: 25,
  aiOveragePerUnitOre: 100,
  apiOveragePerUnitOre: 1,
  smsOveragePerUnitOre: 60,
  emailOveragePerUnitOre: 5,
  storageOveragePerGbOre: 1000,
  usageLimits: {
    aiGenerations: 1000,
    apiCalls: null,
    smsSent: null,
    emailsSent: null,
    storageGb: null,
    users: null,
  },
  paymentDueDays: 14,
};

const emptySnapshot: UsageSnapshot = {
  periodStart: new Date(Date.UTC(2099, 0, 1)),
  periodEnd: new Date(Date.UTC(2099, 1, 1)),
  aiGenerations: 0,
  apiCalls: 0,
  emailsSent: 0,
  smsSent: 0,
  storageBytes: 0,
  activeUsers: 0,
};

test("buildLines → kun plan-linje når ingen overforbruk", () => {
  const lines = buildLines(emptySnapshot, baseConfig, "Apr 2099");
  assert.equal(lines.length, 1);
  assert.equal(lines[0]!.kind, "plan");
  assert.equal(lines[0]!.amountOre, baseConfig.basePlanPriceOre);
});

test("buildLines → legger til overage-linje for AI over inkludert", () => {
  const snapshot: UsageSnapshot = {
    ...emptySnapshot,
    aiGenerations: (baseConfig.usageLimits.aiGenerations ?? 0) + 500,
  };
  const lines = buildLines(snapshot, baseConfig, "Apr 2099");
  const overage = lines.find((l) => l.metric === "ai_generations");
  assert.ok(overage, "skal ha AI-overage-linje");
  assert.equal(overage!.quantity, 500);
  assert.equal(overage!.amountOre, 500 * baseConfig.aiOveragePerUnitOre);
});

test("buildLines → ingen overage når limit er null (ubegrenset)", () => {
  const snapshot: UsageSnapshot = { ...emptySnapshot, smsSent: 9999, emailsSent: 9999 };
  const lines = buildLines(snapshot, baseConfig, "Apr 2099");
  assert.equal(lines.filter((l) => l.kind === "overage").length, 0);
});

test("generateKid → MOD-10 sjekksiffer er deterministisk", () => {
  const kid1 = generateKid("FAK-2026-04");
  const kid2 = generateKid("FAK-2026-04");
  assert.equal(kid1, kid2);
  assert.match(kid1, /^\d+$/);
  assert.notEqual(kid1, generateKid("FAK-2026-05"));
});

test("createInvoiceForPeriod → idempotent på (tenantId, periodStart, periodEnd)", async () => {
  await ensurePlatformBillingTables();
  const periodStart = new Date(Date.UTC(2099, 5, 1));
  const periodEnd = new Date(Date.UTC(2099, 6, 1));
  try {
    const first = await createInvoiceForPeriod(periodStart, periodEnd);
    assert.equal(first.created, true);
    const second = await createInvoiceForPeriod(periodStart, periodEnd);
    assert.equal(second.created, false);
    assert.equal(second.invoice.id, first.invoice.id);
    // Detalj-respons inkluderer events.
    const detail = await getInvoiceWithLines(first.invoice.id);
    assert.ok(detail);
    assert.ok(detail!.events.length >= 2, "skal ha minst created + issued events");
    assert.ok(detail!.events.some((e) => e.kind === "created"));
    assert.ok(detail!.events.some((e) => e.kind === "issued"));
  } finally {
    await db.execute(sql`DELETE FROM platform_invoice_events WHERE invoice_id IN (
      SELECT id FROM platform_invoices WHERE period_start = ${periodStart}
    )`);
    await db.execute(sql`DELETE FROM platform_invoice_lines WHERE invoice_id IN (
      SELECT id FROM platform_invoices WHERE period_start = ${periodStart}
    )`);
    await db.execute(sql`DELETE FROM platform_usage_periods WHERE period_start = ${periodStart}`);
    await db.execute(sql`DELETE FROM platform_invoices WHERE period_start = ${periodStart}`);
  }
});

test("createInvoiceForPeriod → samme periode i forskjellige tenants gir to fakturaer", async () => {
  await ensurePlatformBillingTables();
  const periodStart = new Date(Date.UTC(2099, 7, 1));
  const periodEnd = new Date(Date.UTC(2099, 8, 1));
  try {
    const a = await createInvoiceForPeriod(periodStart, periodEnd, { tenantId: "tenant-a" });
    const b = await createInvoiceForPeriod(periodStart, periodEnd, { tenantId: "tenant-b" });
    assert.equal(a.created, true);
    assert.equal(b.created, true);
    assert.notEqual(a.invoice.id, b.invoice.id);
    assert.equal(a.invoice.tenantId, "tenant-a");
    assert.equal(b.invoice.tenantId, "tenant-b");
    // listInvoices filtrerer per tenant.
    const listA = await listInvoices("tenant-a");
    assert.ok(listA.some((i) => i.id === a.invoice.id));
    assert.ok(!listA.some((i) => i.id === b.invoice.id));
  } finally {
    await db.execute(sql`DELETE FROM platform_invoice_events WHERE invoice_id IN (
      SELECT id FROM platform_invoices WHERE period_start = ${periodStart} AND tenant_id IN ('tenant-a','tenant-b')
    )`);
    await db.execute(sql`DELETE FROM platform_invoice_lines WHERE invoice_id IN (
      SELECT id FROM platform_invoices WHERE period_start = ${periodStart} AND tenant_id IN ('tenant-a','tenant-b')
    )`);
    await db.execute(sql`DELETE FROM platform_usage_periods WHERE period_start = ${periodStart} AND tenant_id IN ('tenant-a','tenant-b')`);
    await db.execute(sql`DELETE FROM platform_invoices WHERE period_start = ${periodStart} AND tenant_id IN ('tenant-a','tenant-b')`);
  }
});

test("previousMonthRange → returnerer riktig forrige måned", () => {
  const now = new Date(Date.UTC(2026, 4, 14));
  const { start, end } = previousMonthRange(now);
  assert.equal(start.getUTCFullYear(), 2026);
  assert.equal(start.getUTCMonth(), 3);
  assert.equal(end.getUTCMonth(), 4);
});
