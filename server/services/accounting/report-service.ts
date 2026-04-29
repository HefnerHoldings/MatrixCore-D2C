// Rapport-service. Genererer JSON-data for de syv standard-rapportene
// regnskapsfører/revisor trenger. PDF/CSV/XML genereres av separate
// formattere som leser fra disse JSON-strukturene. Task #228.
//
// Viktig: alle pengebeløp internt holdes i øre (bigint) helt til de
// formatteres for visning. Dette forhindrer floating-point drift i
// MVA-grunnlagsberegninger og kontrollsummer.

import { db } from "../../db";
import { sql, and, eq, gte, lte, desc } from "drizzle-orm";
import {
  accountingEntries, accountingAccounts, accountingPeriods,
  invoices, invoiceLedger, customers, companyProfiles,
  orders, orderItems,
} from "@shared/schema";
import { aggregateJournal, type JournalAggregate } from "./periods";
import { getRestkontroll, type RestkontrollRow } from "../billing/invoice-service";

// ============================================================
// Periode-utils
// ============================================================

export interface PeriodRange {
  startDate: string;  // 'YYYY-MM-DD'
  endDate: string;    // 'YYYY-MM-DD'
  label: string;      // 'Mai 2026', 'Q2 2026', '2026'
  year: number;
  month: number | null;
  quarter: number | null;
}

const NORWEGIAN_MONTHS = [
  "januar", "februar", "mars", "april", "mai", "juni",
  "juli", "august", "september", "oktober", "november", "desember",
];

export function parsePeriodSpec(spec: string): PeriodRange {
  // 'YYYY-MM' | 'YYYY-Q1..Q4' | 'YYYY'
  const m = /^(\d{4})-(\d{2})$/.exec(spec);
  if (m) {
    const year = Number(m[1]);
    const month = Number(m[2]);
    const lastDay = new Date(year, month, 0).getDate();
    return {
      startDate: `${year}-${String(month).padStart(2, "0")}-01`,
      endDate: `${year}-${String(month).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`,
      label: `${NORWEGIAN_MONTHS[month - 1]} ${year}`,
      year,
      month,
      quarter: null,
    };
  }
  const q = /^(\d{4})-Q([1-4])$/.exec(spec);
  if (q) {
    const year = Number(q[1]);
    const quarter = Number(q[2]);
    const startMonth = (quarter - 1) * 3 + 1;
    const endMonth = startMonth + 2;
    const lastDay = new Date(year, endMonth, 0).getDate();
    return {
      startDate: `${year}-${String(startMonth).padStart(2, "0")}-01`,
      endDate: `${year}-${String(endMonth).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`,
      label: `Q${quarter} ${year}`,
      year,
      month: null,
      quarter,
    };
  }
  const y = /^(\d{4})$/.exec(spec);
  if (y) {
    const year = Number(y[1]);
    return {
      startDate: `${year}-01-01`,
      endDate: `${year}-12-31`,
      label: `${year}`,
      year,
      month: null,
      quarter: null,
    };
  }
  throw new Error(`Ugyldig periode-spec: ${spec} (forventet 'YYYY-MM', 'YYYY-Q1..Q4' eller 'YYYY')`);
}

// ============================================================
// Felles types
// ============================================================

export interface ReportMeta {
  generatedAt: string;
  periodSpec?: string;
  asOf?: string;
  company: {
    name: string;
    orgNumber: string | null;
    address: string | null;
    postalCode: string | null;
    city: string | null;
  };
}

async function loadDefaultCompany() {
  const [c] = await db.select().from(companyProfiles).where(eq(companyProfiles.isDefault, true));
  if (c) return c;
  const [any] = await db.select().from(companyProfiles).limit(1);
  return any ?? null;
}

async function buildMeta(extras: Partial<ReportMeta> = {}): Promise<ReportMeta> {
  const company = await loadDefaultCompany();
  return {
    generatedAt: new Date().toISOString(),
    company: {
      name: company?.name ?? "MatrixCore",
      orgNumber: company?.orgNumber ?? null,
      address: company?.address ?? null,
      postalCode: company?.postalCode ?? null,
      city: company?.city ?? null,
    },
    ...extras,
  };
}

// ============================================================
// 1. Restkontroll-rapport
// ============================================================

export interface RestkontrollReport {
  meta: ReportMeta;
  asOf: string;
  rows: Array<RestkontrollRow & { customerName: string | null }>;
  totalOutstanding: number;
}

export async function buildRestkontrollReport(asOf?: string): Promise<RestkontrollReport> {
  const rows = await getRestkontroll();
  const customerIds = Array.from(new Set(rows.map((r) => r.customerId).filter((x): x is string => Boolean(x))));
  let customerNames = new Map<string, string>();
  if (customerIds.length > 0) {
    const cs = await db.select({
      id: customers.id, firstName: customers.firstName, lastName: customers.lastName, email: customers.email,
    }).from(customers).where(sql`${customers.id} IN (${sql.join(customerIds.map((id) => sql`${id}`), sql`, `)})`);
    customerNames = new Map(cs.map((c) => [c.id, [c.firstName, c.lastName].filter(Boolean).join(" ").trim() || c.email || c.id]));
  }
  const enriched = rows.map((r) => ({
    ...r,
    customerName: r.customerId ? customerNames.get(r.customerId) ?? null : null,
  }));
  const totalOutstanding = enriched.reduce((s, r) => s + r.outstanding, 0);
  return {
    meta: await buildMeta({ asOf: asOf ?? new Date().toISOString().slice(0, 10) }),
    asOf: asOf ?? new Date().toISOString().slice(0, 10),
    rows: enriched,
    totalOutstanding,
  };
}

// ============================================================
// 2. Aldersfordeling (aging AR)
// ============================================================

export interface AgingReport {
  meta: ReportMeta;
  asOf: string;
  byCustomer: Array<{
    customerId: string | null;
    customerName: string | null;
    bucket0_30: number;
    bucket31_60: number;
    bucket61_90: number;
    bucket91plus: number;
    total: number;
    invoiceCount: number;
  }>;
  totals: {
    bucket0_30: number;
    bucket31_60: number;
    bucket61_90: number;
    bucket91plus: number;
    grandTotal: number;
  };
}

export async function buildAgingReport(asOf?: string): Promise<AgingReport> {
  const restk = await buildRestkontrollReport(asOf);
  const grouped = new Map<string, AgingReport["byCustomer"][number]>();
  for (const r of restk.rows) {
    const key = r.customerId ?? "_unknown";
    const cur = grouped.get(key) ?? {
      customerId: r.customerId,
      customerName: r.customerName,
      bucket0_30: 0, bucket31_60: 0, bucket61_90: 0, bucket91plus: 0, total: 0, invoiceCount: 0,
    };
    if (r.ageDays < 30) cur.bucket0_30 += r.outstanding;
    else if (r.ageDays < 60) cur.bucket31_60 += r.outstanding;
    else if (r.ageDays < 90) cur.bucket61_90 += r.outstanding;
    else cur.bucket91plus += r.outstanding;
    cur.total += r.outstanding;
    cur.invoiceCount += 1;
    grouped.set(key, cur);
  }
  const byCustomer = Array.from(grouped.values()).sort((a, b) => b.total - a.total);
  const totals = byCustomer.reduce(
    (acc, c) => ({
      bucket0_30: acc.bucket0_30 + c.bucket0_30,
      bucket31_60: acc.bucket31_60 + c.bucket31_60,
      bucket61_90: acc.bucket61_90 + c.bucket61_90,
      bucket91plus: acc.bucket91plus + c.bucket91plus,
      grandTotal: acc.grandTotal + c.total,
    }),
    { bucket0_30: 0, bucket31_60: 0, bucket61_90: 0, bucket91plus: 0, grandTotal: 0 },
  );
  return { meta: restk.meta, asOf: restk.asOf, byCustomer, totals };
}

// ============================================================
// 3. MVA-grunnlag per termin
// ============================================================

export interface VatBasisReport {
  meta: ReportMeta;
  period: PeriodRange;
  rows: Array<{
    rate: number;
    label: string;
    salesAccount: string;
    vatAccount: string | null;
    base: number;     // grunnlag (sum kredit på salg-konto, dvs. eks. mva)
    vatAmount: number; // sum kredit på mva-konto
  }>;
  totalBase: number;
  totalVat: number;
}

export async function buildVatBasisReport(periodSpec: string): Promise<VatBasisReport> {
  const period = parsePeriodSpec(periodSpec);
  // Hent alle salgs- og mva-konti
  const accounts = await db.select().from(accountingAccounts);
  const salesAccounts = accounts.filter((a) => a.kind === "income");
  const vatAccounts = accounts.filter((a) => a.kind === "liability" && a.code.startsWith("27"));

  const rows: VatBasisReport["rows"] = [];
  let totalBase = 0;
  let totalVat = 0;

  for (const sa of salesAccounts) {
    const rate = sa.vatRate ?? 0;
    const va = vatAccounts.find((v) => v.vatRate === rate) ?? null;

    const baseRows = await db.execute(sql`
      SELECT COALESCE(SUM(credit) - SUM(debit), 0)::bigint AS net
      FROM accounting_entries e
      JOIN accounting_periods p ON p.id = e.period_id
      WHERE e.account = ${sa.code}
        AND p.year * 100 + p.month >= ${period.year * 100 + (period.month ?? 1)}
        AND p.year * 100 + p.month <= ${period.year * 100 + (period.month ?? 12)}
    `);
    const base = Number((baseRows.rows[0] as { net: number | string }).net);

    let vatAmount = 0;
    if (va) {
      const vatRows = await db.execute(sql`
        SELECT COALESCE(SUM(credit) - SUM(debit), 0)::bigint AS net
        FROM accounting_entries e
        JOIN accounting_periods p ON p.id = e.period_id
        WHERE e.account = ${va.code}
          AND p.year * 100 + p.month >= ${period.year * 100 + (period.month ?? 1)}
          AND p.year * 100 + p.month <= ${period.year * 100 + (period.month ?? 12)}
      `);
      vatAmount = Number((vatRows.rows[0] as { net: number | string }).net);
    }

    if (base !== 0 || vatAmount !== 0) {
      rows.push({
        rate,
        label: rate === 0 ? "Avgiftsfri" : `${rate}%`,
        salesAccount: sa.code,
        vatAccount: va?.code ?? null,
        base,
        vatAmount,
      });
      totalBase += base;
      totalVat += vatAmount;
    }
  }

  return { meta: await buildMeta({ periodSpec }), period, rows, totalBase, totalVat };
}

// ============================================================
// 4. Salgsjournal
// ============================================================

export interface SalesJournalReport {
  meta: ReportMeta;
  period: PeriodRange;
  rows: Array<{
    invoiceId: string;
    invoiceNumber: string | null;
    issuedAt: Date | null;
    customerName: string | null;
    amountExVat: number;
    vatAmount: number;
    amountIncVat: number;
    status: string | null;
    paidAt: Date | null;
  }>;
  totals: {
    amountExVat: number;
    vatAmount: number;
    amountIncVat: number;
    invoiceCount: number;
  };
}

export async function buildSalesJournalReport(periodSpec: string): Promise<SalesJournalReport> {
  const period = parsePeriodSpec(periodSpec);
  const invs = await db.execute(sql`
    SELECT i.id, i.invoice_number AS "invoiceNumber", i.issued_at AS "issuedAt",
           i.amount, i.vat_amount AS "vatAmount", i.status, i.paid_at AS "paidAt",
           i.customer_id AS "customerId",
           c.first_name AS "firstName", c.last_name AS "lastName", c.email AS "email"
    FROM invoices i
    LEFT JOIN customers c ON c.id = i.customer_id
    WHERE i.status IN ('issued','paid','overdue','reminder_sent','inkasso','cancelled')
      AND i.issued_at IS NOT NULL
      AND i.issued_at::date >= ${period.startDate}::date
      AND i.issued_at::date <= ${period.endDate}::date
    ORDER BY i.issued_at ASC, i.invoice_number ASC
  `);
  const rows: SalesJournalReport["rows"] = (invs.rows as Array<Record<string, unknown>>).map((r) => {
    const amount = Number(r.amount ?? 0);
    const vat = Number(r.vatAmount ?? 0);
    const name = [r.firstName, r.lastName].filter(Boolean).join(" ").trim() || (r.email as string | null) || null;
    return {
      invoiceId: r.id as string,
      invoiceNumber: (r.invoiceNumber as string | null) ?? null,
      issuedAt: r.issuedAt ? new Date(r.issuedAt as string) : null,
      customerName: name,
      amountExVat: amount - vat,
      vatAmount: vat,
      amountIncVat: amount,
      status: (r.status as string | null) ?? null,
      paidAt: r.paidAt ? new Date(r.paidAt as string) : null,
    };
  });
  const totals = rows.reduce(
    (acc, r) => ({
      amountExVat: acc.amountExVat + r.amountExVat,
      vatAmount: acc.vatAmount + r.vatAmount,
      amountIncVat: acc.amountIncVat + r.amountIncVat,
      invoiceCount: acc.invoiceCount + 1,
    }),
    { amountExVat: 0, vatAmount: 0, amountIncVat: 0, invoiceCount: 0 },
  );
  return { meta: await buildMeta({ periodSpec }), period, rows, totals };
}

// ============================================================
// 5. Kundespesifikasjon
// ============================================================

export interface CustomerLedgerExport {
  meta: ReportMeta;
  period: PeriodRange;
  customer: { id: string; name: string; email: string | null; phone: string | null };
  openingBalance: number;
  closingBalance: number;
  movements: Array<{
    date: string;
    type: string;       // 'invoice' | 'payment' | 'credit' | 'writeoff' | 'reminder'
    reference: string | null;
    description: string | null;
    debit: number;
    credit: number;
    runningBalance: number;
  }>;
}

export async function buildCustomerLedgerReport(customerId: string, periodSpec: string): Promise<CustomerLedgerExport> {
  const period = parsePeriodSpec(periodSpec);
  const [c] = await db.select().from(customers).where(eq(customers.id, customerId));
  if (!c) throw new Error(`Kunde ikke funnet: ${customerId}`);

  // IB = sum av åpne fordringer + ledger-bevegelser før periodens start
  const openingRes = await db.execute(sql`
    SELECT COALESCE(SUM(l.amount), 0)::bigint AS net
    FROM invoice_ledger l
    JOIN invoices i ON i.id = l.invoice_id
    WHERE i.customer_id = ${customerId}
      AND l.occurred_at < ${period.startDate}::timestamptz
  `);
  const openingBalance = Number((openingRes.rows[0] as { net: number | string }).net);

  const movs = await db.execute(sql`
    SELECT l.id, l.invoice_id AS "invoiceId", l.event_type AS "eventType", l.amount,
           l.reference, l.description, l.occurred_at AS "occurredAt",
           i.invoice_number AS "invoiceNumber"
    FROM invoice_ledger l
    JOIN invoices i ON i.id = l.invoice_id
    WHERE i.customer_id = ${customerId}
      AND l.occurred_at >= ${period.startDate}::timestamptz
      AND l.occurred_at <= ${period.endDate}::timestamptz + interval '1 day'
    ORDER BY l.occurred_at ASC
  `);

  let running = openingBalance;
  const movements: CustomerLedgerExport["movements"] = (movs.rows as Array<Record<string, unknown>>).map((m) => {
    const amount = Number(m.amount);
    const debit = amount > 0 ? amount : 0;
    const credit = amount < 0 ? -amount : 0;
    running += amount;
    const occurredAt = m.occurredAt as string | Date;
    return {
      date: typeof occurredAt === "string" ? occurredAt.slice(0, 10) : occurredAt.toISOString().slice(0, 10),
      type: (m.eventType as string) ?? "unknown",
      reference: (m.invoiceNumber as string | null) ?? (m.reference as string | null) ?? null,
      description: (m.description as string | null) ?? null,
      debit,
      credit,
      runningBalance: running,
    };
  });

  const name = [c.firstName, c.lastName].filter(Boolean).join(" ").trim() || c.email || c.phone || c.id;

  return {
    meta: await buildMeta({ periodSpec }),
    period,
    customer: { id: c.id, name, email: c.email ?? null, phone: c.phone ?? null },
    openingBalance,
    closingBalance: running,
    movements,
  };
}

// ============================================================
// 6. Periodeavslutning (samle-bilag)
// ============================================================

export interface PeriodCloseReport {
  meta: ReportMeta;
  period: string;          // 'YYYY-MM'
  year: number;
  month: number | null;
  periodId: string | null;
  status: string | null;
  aggregates: JournalAggregate[];
  vouchers: Array<{
    voucherNumber: string;
    date: string;            // 'YYYY-MM-DD'
    description: string;
    lines: Array<{
      account: string;
      debit: number;
      credit: number;
      description: string | null;
      dimensionFront: string | null;
      invoiceId: string | null;
    }>;
  }>;
  controlSum: {
    totalDebit: number;
    totalCredit: number;
    balanced: boolean;
  };
}

export async function buildPeriodCloseReport(periodSpec: string): Promise<PeriodCloseReport> {
  const period = parsePeriodSpec(periodSpec);
  if (period.month == null) {
    throw new Error("Periodeavslutning krever måneds-spec (YYYY-MM)");
  }

  const [periodRow] = await db.select().from(accountingPeriods)
    .where(and(eq(accountingPeriods.year, period.year), eq(accountingPeriods.month, period.month)));
  const periodId = periodRow?.id ?? null;

  let aggregates: JournalAggregate[] = [];
  let vouchers: PeriodCloseReport["vouchers"] = [];
  let totalDebit = 0;
  let totalCredit = 0;

  if (periodId) {
    aggregates = await aggregateJournal(periodId);

    // Bygg samle-bilag pr unik voucher_number
    const entries = await db.select().from(accountingEntries)
      .where(eq(accountingEntries.periodId, periodId))
      .orderBy(accountingEntries.voucherNumber, accountingEntries.entryDate);

    const grouped = new Map<string, PeriodCloseReport["vouchers"][number]>();
    for (const e of entries) {
      const key = e.voucherNumber || "UKLASSIFISERT";
      const debit = Number(e.debit ?? 0);
      const credit = Number(e.credit ?? 0);
      totalDebit += debit;
      totalCredit += credit;
      const cur = grouped.get(key) ?? {
        voucherNumber: key,
        date: typeof e.entryDate === "string" ? e.entryDate : e.entryDate.toISOString().slice(0, 10),
        description: e.description ?? "",
        lines: [],
      };
      cur.lines.push({
        account: e.account,
        debit,
        credit,
        description: e.description ?? null,
        dimensionFront: e.dimensionFront ?? null,
        invoiceId: e.invoiceId ?? null,
      });
      grouped.set(key, cur);
    }
    vouchers = Array.from(grouped.values()).sort((a, b) => a.voucherNumber.localeCompare(b.voucherNumber));
  }

  return {
    meta: await buildMeta({ periodSpec }),
    period: periodSpec,
    year: period.year,
    month: period.month,
    periodId,
    status: periodRow?.status ?? null,
    aggregates,
    vouchers,
    controlSum: {
      totalDebit,
      totalCredit,
      balanced: totalDebit === totalCredit,
    },
  };
}

// ============================================================
// Hjelpere som SAF-T-bygger og konnektorer trenger
// ============================================================

export interface InvoiceWithItems {
  invoice: typeof invoices.$inferSelect;
  customer: { id: string; name: string; email: string | null } | null;
  items: Array<typeof orderItems.$inferSelect>;
  order: typeof orders.$inferSelect | null;
}

export async function loadInvoicesForPeriod(periodSpec: string): Promise<InvoiceWithItems[]> {
  const period = parsePeriodSpec(periodSpec);
  const invs = await db.execute(sql`
    SELECT i.* FROM invoices i
    WHERE i.status IN ('issued','paid','overdue','reminder_sent','inkasso','cancelled')
      AND i.issued_at IS NOT NULL
      AND i.issued_at::date >= ${period.startDate}::date
      AND i.issued_at::date <= ${period.endDate}::date
    ORDER BY i.issued_at ASC
  `);
  const invList = invs.rows as Array<typeof invoices.$inferSelect>;
  if (invList.length === 0) return [];

  const orderIds = Array.from(new Set(invList.map((i) => i.orderId).filter((x): x is string => Boolean(x))));
  const customerIds = Array.from(new Set(invList.map((i) => i.customerId).filter((x): x is string => Boolean(x))));
  const orderRows = orderIds.length > 0
    ? await db.execute(sql`SELECT * FROM orders WHERE id IN (${sql.join(orderIds.map((id) => sql`${id}`), sql`, `)})`)
    : { rows: [] };
  const itemRows = orderIds.length > 0
    ? await db.execute(sql`SELECT * FROM order_items WHERE order_id IN (${sql.join(orderIds.map((id) => sql`${id}`), sql`, `)})`)
    : { rows: [] };
  const customerRows = customerIds.length > 0
    ? await db.execute(sql`SELECT id, first_name, last_name, email FROM customers WHERE id IN (${sql.join(customerIds.map((id) => sql`${id}`), sql`, `)})`)
    : { rows: [] };

  const orderById = new Map((orderRows.rows as Array<typeof orders.$inferSelect>).map((o) => [o.id, o]));
  const itemsByOrder = new Map<string, Array<typeof orderItems.$inferSelect>>();
  for (const it of itemRows.rows as Array<typeof orderItems.$inferSelect>) {
    const arr = itemsByOrder.get(it.orderId) ?? [];
    arr.push(it);
    itemsByOrder.set(it.orderId, arr);
  }
  const customerById = new Map(
    (customerRows.rows as Array<{ id: string; first_name: string | null; last_name: string | null; email: string | null }>).map((c) => [
      c.id,
      { id: c.id, name: [c.first_name, c.last_name].filter(Boolean).join(" ").trim() || c.email || c.id, email: c.email },
    ]),
  );

  return invList.map((inv) => ({
    invoice: inv,
    customer: inv.customerId ? customerById.get(inv.customerId) ?? null : null,
    items: inv.orderId ? itemsByOrder.get(inv.orderId) ?? [] : [],
    order: inv.orderId ? orderById.get(inv.orderId) ?? null : null,
  }));
}

export async function loadCustomersForPeriod(periodSpec: string): Promise<Array<{ id: string; name: string; email: string | null; phone: string | null; orgNumber: string | null }>> {
  const period = parsePeriodSpec(periodSpec);
  const rows = await db.execute(sql`
    SELECT DISTINCT c.id, c.first_name AS "firstName", c.last_name AS "lastName", c.email, c.phone
    FROM customers c
    JOIN invoices i ON i.customer_id = c.id
    WHERE i.issued_at IS NOT NULL
      AND i.issued_at::date >= ${period.startDate}::date
      AND i.issued_at::date <= ${period.endDate}::date
  `);
  return (rows.rows as Array<Record<string, unknown>>).map((r) => ({
    id: r.id as string,
    name: [r.firstName, r.lastName].filter(Boolean).join(" ").trim() || (r.email as string | null) || (r.phone as string | null) || (r.id as string),
    email: (r.email as string | null) ?? null,
    phone: (r.phone as string | null) ?? null,
    orgNumber: null,
  }));
}
